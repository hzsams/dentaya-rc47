'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import Link from '@/lib/i18n/UiLink';
import UiNode from '@/lib/i18n/UiNode';
import UserText from '@/lib/i18n/UserText';
import { useTranslation } from '@/lib/i18n';
import { dueLabel, homeStatus } from '@/lib/home-dashboard';
import { supabase } from '@/lib/supabase';
import { canAccessWorkspaceRoute } from '../../../electron/workspace-policy.cjs';
import DentayaIcon from '../DentayaIcon';
import { useWorkspaceSession } from '../WorkspaceSession';
import './cad-job-center.css';

type JobView = 'all' | 'new' | 'saved';
type Project = { id: string; status: string; updated_at: string };
type Job = {
    id: string;
    case_number: string;
    patient_reference: string;
    title: string;
    status: string;
    due_date: string | null;
    tooth_codes: string[];
    material: string | null;
    shade: string | null;
    projects: Project[] | Project | null;
};
type Snapshot = { key: string; rows: Job[]; total: number; failed: boolean };
const pageSize = 40;
const projectLabels: Record<string,string> = {
    draft: 'Taslak', working: 'Çalışılıyor', ready_for_review: 'Onay bekliyor',
    revision: 'Revizyon', approved: 'Onaylandı', archived: 'Arşiv',
};

function jobProject(job: Job | undefined) {
    return Array.isArray(job?.projects) ? job.projects[0] : job?.projects;
}

function openInDesktop(event: MouseEvent<HTMLAnchorElement>) {
    if (!window.dentayaDesktop?.bindWorkspace || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.open(event.currentTarget.href, '_blank', 'noopener');
}

export default function CadJobCenter() {
    const { workspace } = useWorkspaceSession();
    if (!workspace || !canAccessWorkspaceRoute(workspace, '/design')) return null;
    return <JobRegister key={workspace.id} laboratoryId={workspace.id}/>;
}

function JobRegister({ laboratoryId }: { laboratoryId: string }) {
    const { t, intlLocale } = useTranslation();
    const [view, setView] = useState<JobView>('all');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(0);
    const [refresh, setRefresh] = useState(0);
    const [selection, setSelection] = useState('');
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const term = search.trim();
    const requestKey = JSON.stringify([laboratoryId, view, term, page, refresh]);
    const data = snapshot?.key === requestKey ? snapshot : null;
    const jobs = data?.rows ?? [];
    const selected = jobs.find(job => job.id === selection) ?? jobs[0];
    const selectedProject = jobProject(selected);
    const lastPage = Math.max(0, Math.ceil((data?.total ?? 0) / pageSize) - 1);

    useEffect(() => {
        const reload = () => setRefresh(value => value + 1);
        window.addEventListener('focus', reload);
        return () => window.removeEventListener('focus', reload);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            try {
                let query = supabase.from('cases')
                    .select('id,case_number,patient_reference,title,status,due_date,tooth_codes,material,shade,projects:design_projects(id,status,updated_at)', { count: 'exact' })
                    .eq('lab_org_id', laboratoryId)
                    .neq('status', 'cancelled')
                    .eq('projects.lab_org_id', laboratoryId);
                if (view === 'new') query = query.is('projects', null);
                if (view === 'saved') query = query.not('projects', 'is', null);
                if (term) {
                    const pattern = JSON.stringify(`%${term.replace(/[\\%_*]/g, '\\$&')}%`);
                    query = query.or(`case_number.ilike.${pattern},title.ilike.${pattern},patient_reference.ilike.${pattern}`);
                }
                const { data: rows, count, error, status } = await query
                    .order('updated_at', { ascending: false }).order('id')
                    .range(page * pageSize, (page + 1) * pageSize - 1)
                    .abortSignal(controller.signal);
                if (controller.signal.aborted) return;
                if (page > 0 && status === 416) { setPage(0); return; }
                if (error || count === null) throw error ?? new Error('CAD_JOB_COUNT_UNAVAILABLE');
                const boundary = Math.max(0, Math.ceil(count / pageSize) - 1);
                if (page > boundary) { setPage(boundary); return; }
                setSnapshot({ key: requestKey, rows: (rows ?? []) as Job[], total: count, failed: false });
            } catch {
                if (!controller.signal.aborted) setSnapshot({ key: requestKey, rows: [], total: 0, failed: true });
            }
        }
        const timer = window.setTimeout(() => void load(), term ? 220 : 0);
        return () => { window.clearTimeout(timer); controller.abort(); };
    }, [laboratoryId, page, requestKey, term, view]);

    function chooseView(next: JobView) {
        setView(next);
        setPage(0);
        setSelection('');
    }
    const jobViews: Array<[JobView, string]> = [['all', 'Tümü'], ['new', 'Yeni tasarım'], ['saved', 'Kayıtlı tasarımlar']];
    const dateFormatter = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' });

    return <UiNode as="main" className="cad-job-center" aria-busy={!data}>
        <UiNode as="header" className="cad-job-center-heading">
            <UiNode as="h1"><DentayaIcon name="design" size={18}/>CAD İş Merkezi</UiNode>
            <UiNode as="button" type="button" disabled={!data} onClick={() => setRefresh(value => value + 1)}>
                <DentayaIcon name="history" size={15}/>Yenile
            </UiNode>
        </UiNode>
        <UiNode as="div" className="cad-job-register">
            <UiNode as="section" className="cad-job-queue" aria-label="Vakalar">
                <UiNode as="div" className="cad-job-filters">
                    <UiNode as="div" role="group" aria-label="Arama ve filtreler">
                        {jobViews.map(([key, title]) => <UiNode as="button" type="button" key={key} aria-pressed={view === key}
                            onClick={() => chooseView(key)}>{t(title)}</UiNode>)}
                    </UiNode>
                    <UiNode as="label"><DentayaIcon name="search" size={15}/>
                        <UiNode as="input" type="search" maxLength={100} value={search} aria-label="CAD işi ara" placeholder={t('CAD işi ara')}
                            onChange={event => { setSearch(event.target.value); setPage(0); setSelection(''); }}/>
                    </UiNode>
                </UiNode>
                <UiNode as="div" className="cad-job-table-scroll">
                    <UiNode as="table" className="cad-job-table">
                        <UiNode as="thead"><UiNode as="tr">
                            <UiNode as="th" scope="col">Vaka / Hasta Ref</UiNode><UiNode as="th" scope="col">Vaka</UiNode>
                            <UiNode as="th" scope="col">Tasarım</UiNode><UiNode as="th" scope="col">Termin</UiNode>
                        </UiNode></UiNode>
                        <UiNode as="tbody">{jobs.map(job => {
                            const project = jobProject(job);
                            return <UiNode as="tr" key={job.id} data-selected={selected?.id === job.id}>
                                <UiNode as="td"><UiNode as="button" type="button" className="cad-job-select" aria-pressed={selected?.id === job.id}
                                    onClick={() => setSelection(job.id)}><UserText>{job.case_number}</UserText></UiNode>
                                    {job.patient_reference && <UiNode as="small"><UserText>{job.patient_reference}</UserText></UiNode>}
                                </UiNode>
                                <UiNode as="td"><UserText>{job.title}</UserText></UiNode>
                                <UiNode as="td">{project ? t(projectLabels[project.status] ?? project.status) : t('Yeni tasarım')}</UiNode>
                                <UiNode as="td">{dueLabel(job.due_date, intlLocale())}</UiNode>
                            </UiNode>;
                        })}</UiNode>
                    </UiNode>
                    {!data && <UiNode as="p" role="status">Vaka yükleniyor…</UiNode>}
                    {data?.failed && <UiNode as="p" role="alert">Veriler güncellenemedi.</UiNode>}
                    {data && !data.failed && jobs.length === 0 && <UiNode as="p" role="status">Sonuç bulunamadı.</UiNode>}
                </UiNode>
                {data && !data.failed && data.total > pageSize && <UiNode as="footer" className="cad-job-pages">
                    <UiNode as="button" type="button" aria-label="Geri" disabled={page === 0} onClick={() => setPage(value => value - 1)}>‹</UiNode>
                    <UiNode as="span">{page + 1} / {lastPage + 1}</UiNode>
                    <UiNode as="button" type="button" aria-label="Sonraki" disabled={page === lastPage} onClick={() => setPage(value => value + 1)}>›</UiNode>
                </UiNode>}
            </UiNode>
            <UiNode as="aside" className="cad-job-info" aria-labelledby="cad-job-info-title">
                <UiNode as="h2" id="cad-job-info-title">Vaka bilgisi</UiNode>
                {selected && <>
                    <UiNode as="h3"><UserText>{selected.title}</UserText></UiNode>
                    <UiNode as="dl">
                        <UiNode as="div"><UiNode as="dt">Vaka / Hasta Ref</UiNode><UiNode as="dd"><UserText>{[selected.case_number, selected.patient_reference].filter(Boolean).join(' · ')}</UserText></UiNode></UiNode>
                        <UiNode as="div"><UiNode as="dt">Diş</UiNode><UiNode as="dd">{selected.tooth_codes?.join(', ') || '—'}</UiNode></UiNode>
                        <UiNode as="div"><UiNode as="dt">Materyal</UiNode><UiNode as="dd"><UserText>{[selected.material, selected.shade].filter(Boolean).join(' · ') || '—'}</UserText></UiNode></UiNode>
                        <UiNode as="div"><UiNode as="dt">Vaka durumu</UiNode><UiNode as="dd">{t(homeStatus(selected.status))}</UiNode></UiNode>
                        <UiNode as="div"><UiNode as="dt">Termin</UiNode><UiNode as="dd">{dueLabel(selected.due_date, intlLocale())}</UiNode></UiNode>
                        {selectedProject && <UiNode as="div"><UiNode as="dt">Son güncelleme</UiNode><UiNode as="dd">{dateFormatter.format(new Date(selectedProject.updated_at))}</UiNode></UiNode>}
                    </UiNode>
                    <Link className="cad-job-open" href={`/design?case=${encodeURIComponent(selected.id)}`} onClick={openInDesktop} prefetch={false}>
                        <DentayaIcon name="design" size={16}/>{t(selectedProject ? 'Tasarımı aç' : 'Tasarıma başla')}
                    </Link>
                </>}
            </UiNode>
        </UiNode>
    </UiNode>;
}

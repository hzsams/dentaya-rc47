"use client";
import { tableRowNavigation } from '@/lib/table-row-navigation';
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from '@/lib/i18n/UserText';
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import WorkspaceLauncher from "@/app/WorkspaceLauncher";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import { canAccessWorkspaceRoute, canSaveWorkspaceScan } from "../../../electron/workspace-policy.cjs";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import ScanModelViewer from "./ScanModelViewer";
import ScanCompareViewer from "./ScanCompareViewer";
import CadIcon from "@/app/design/CadIcon";
import "./scan-history.css";
type ScanSubject = {
    id: string;
    label: string;
    reference: string | null;
    demo_mode: boolean;
    caseIds?: string[];
};
type Org = {
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
    role: string;
};
type CaseSubject = {
    id: string;
    patient_id: string;
    patient_reference: string;
    case_number: string;
    title: string;
};
type Scan = {
    id: string;
    scan_ref: string;
    patient_id: string;
    case_id: string | null;
    scan_type: string;
    arch: string;
    scanner_brand: string | null;
    scanner_model: string | null;
    captured_at: string;
    file_name: string | null;
    mesh_points: number | null;
    triangle_count: number | null;
    completeness_score: number | null;
    occlusion_rms_mm: number | null;
    shade_reference: string | null;
    metrics: Record<string, unknown> | null;
    notes: string | null;
    demo_mode: boolean;
    storage_bucket: string | null;
    storage_path: string | null;
    scan_origin: "clinic" | "laboratory";
    scan_purpose: string | null;
};
export default function ScansPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [org, setOrg] = useState<Org | null>(null);
    const [subjects, setSubjects] = useState<ScanSubject[]>([]);
    const [selectedPatient, setSelectedPatient] = useState("");
    const [scans, setScans] = useState<Scan[]>([]);
    const [notice, setNotice] = useState("");
    const [arch, setArch] = useState("all");
    const [origin, setOrigin] = useState("all");
    const [viewerScan, setViewerScan] = useState<Scan | null>(null);
    const [compareOpen, setCompareOpen] = useState(false);
    const [selectedScanId, setSelectedScanId] = useState("");
    const { workspace } = useWorkspaceSession();
    const authority = org && workspace?.id === org.id ? { type: org.org_type, role: org.role } : null;
    const canDesign = canAccessWorkspaceRoute(authority, "/design") && canAccessWorkspaceRoute(workspace, "/design");
    const canRecord = canSaveWorkspaceScan(authority) && canSaveWorkspaceScan(workspace);
    useEffect(() => {
        let active = true;
        async function init() {
            const { data: auth } = await supabase.auth.getSession();
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: m } = await getActiveMembership(user.id);
            if (!active) return;
            if (!m) {
                setNotice("Aktif kurum bulunamadı.");
                setLoading(false);
                return;
            }
            const { data: o } = await supabase.from("organizations").select("id,name,org_type").eq("id", m.organization_id).maybeSingle();
            if (!o) {
                setNotice("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            const current = { ...o, role: m.role } as Org;
            if (!active)
                return;
            setOrg(current);
            if (current.org_type !== "clinic" && current.org_type !== "laboratory") {
                setNotice("Tarama Merkezi klinik ve laboratuvar çalışma alanları içindir.");
                setLoading(false);
                return;
            }
            let rows: ScanSubject[] = [];
            if (current.org_type === "clinic") {
                const { data, error } = await supabase.from("patients").select("id,external_ref,first_name,last_name,demo_mode").eq("owning_org_id", current.id).order("created_at", { ascending: false }).limit(300);
                if (error) {
                    setNotice(error.message);
                    setLoading(false);
                    return;
                }
                rows = ((data ?? []) as Array<{
                    id: string;
                    external_ref: string | null;
                    first_name: string;
                    last_name: string;
                    demo_mode: boolean;
                }>).map(p => ({ id: p.id, label: `${p.first_name} ${p.last_name}`.trim(), reference: p.external_ref, demo_mode: p.demo_mode }));
            }
            else {
                const { data, error } = await supabase.from("cases").select("id,patient_id,patient_reference,case_number,title").eq("lab_org_id", current.id).neq("status", "cancelled").order("updated_at", { ascending: false }).limit(300);
                if (error) {
                    setNotice(error.message);
                    setLoading(false);
                    return;
                }
                const caseRows = (data ?? []) as CaseSubject[];
                const byPatient = new Map<string, ScanSubject>();
                for (const record of caseRows) {
                    const subject = byPatient.get(record.patient_id);
                    if (subject) subject.caseIds?.push(record.id);
                    else byPatient.set(record.patient_id, {
                        id: record.patient_id, label: record.patient_reference, reference: `${record.case_number} · ${record.title}`,
                        demo_mode: false, caseIds: [record.id],
                    });
                }
                rows = [...byPatient.values()];
            }
            if (!active)
                return;
            setSubjects(rows);
            const requested = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("patient") ?? "" : "";
            setSelectedPatient(rows.some(x => x.id === requested) ? requested : (rows.find(x => x.demo_mode)?.id ?? rows[0]?.id ?? ""));
            setLoading(false);
        }
        void init();
        return () => { active = false; };
    }, [router]);
    const subject = subjects.find(x => x.id === selectedPatient) ?? null;
    useEffect(() => {
        setScans([]);
        setSelectedScanId("");
        setViewerScan(null);
        setCompareOpen(false);
        if (!subject) return;
        const controller = new AbortController();
        const query = supabase.from("scan_sessions").select("id,scan_ref,patient_id,case_id,scan_type,arch,scanner_brand,scanner_model,captured_at,file_name,mesh_points,triangle_count,completeness_score,occlusion_rms_mm,shade_reference,metrics,notes,demo_mode,storage_bucket,storage_path,scan_origin,scan_purpose")
            .eq("patient_id", subject.id).order("captured_at", { ascending: false }).limit(500).abortSignal(controller.signal);
        if (subject.caseIds) query.in("case_id", subject.caseIds);
        void query.then(({data,error}) => {
            if (controller.signal.aborted) return;
            if (error) setNotice(error.message);
            else setScans((data ?? []) as Scan[]);
        });
        return () => controller.abort();
    }, [subject]);
    const filtered = useMemo(() => scans.filter(x => x.patient_id === selectedPatient &&
        (arch === "all" || x.arch === arch) && (origin === "all" || x.scan_origin === origin)),
        [scans, selectedPatient, arch, origin]);
    const selectedScan = filtered.find(scan => scan.id === selectedScanId) ?? filtered[0];
    const comparison = useMemo(() => {
        if (!selectedScan?.arch || selectedScan.arch === "other") return null;
        // The query is ordered by capture time descending. Use the preceding
        // visit for the selected scan, or the following visit for the oldest.
        const series = filtered.filter(x => x.arch === selectedScan.arch && x.demo_mode === selectedScan.demo_mode);
        const index = series.indexOf(selectedScan);
        if (index < 0 || series.length < 2) return null;
        const newest = series[index + 1] ? selectedScan : series[index - 1];
        const older = series[index + 1] ?? selectedScan;
        if (older.id === newest.id) return null;
        return { newest, older };
    }, [filtered, selectedScan]);
    if (loading) return <LoadingExperience title="Tarama verileri yükleniyor…"/>;
    const scanStudioHref = `/scan-studio${selectedPatient ? `?patient=${encodeURIComponent(selectedPatient)}` : ""}`;
    return <UiNode as="main" className="scan-history">
        <WorkspaceLauncher />
        <UiNode as="header" className="scan-history-title">
            <UiNode as="h1">Tarama Merkezi</UiNode>
            {canRecord && <Link href={scanStudioHref} className="scan-history-primary"><CadIcon name="file" size={16}/>Yeni Tarama</Link>}
        </UiNode>
        {notice && <UiNode as="div" className="scan-history-notice" role="status">{notice}</UiNode>}
        <UiNode as="div" className="scan-history-toolbar">
            <UiNode as="label">
                {org?.org_type === "laboratory" ? "Vaka / Hasta Ref" : uiText("Hasta")}
                <UiNode as="select" value={selectedPatient} onChange={event => setSelectedPatient(event.target.value)}>
                    {!subjects.length && <UiNode as="option" value="">—</UiNode>}
                    {subjects.map(item => <UiNode as="option" key={item.id} value={item.id}><UserText>{item.label}</UserText>{item.demo_mode ? " · Demo" : ""}</UiNode>)}
                </UiNode>
            </UiNode>
            <UiNode as="label">Ark / Bölge
                <UiNode as="select" value={arch} onChange={event => setArch(event.target.value)}>
                    <UiNode as="option" value="all">Tüm bölgeler</UiNode>
                    {["upper", "lower", "full", "bite", "tooth"].map(value => <UiNode as="option" key={value} value={value}>{archLabel(value)}</UiNode>)}
                </UiNode>
            </UiNode>
            <UiNode as="label">Kaynak
                <UiNode as="select" value={origin} onChange={event => setOrigin(event.target.value)}>
                    <UiNode as="option" value="all">Klinik + Laboratuvar</UiNode>
                    <UiNode as="option" value="clinic">{uiText("Klinik")}</UiNode>
                    <UiNode as="option" value="laboratory">{uiText("Laboratuvar")}</UiNode>
                </UiNode>
            </UiNode>
            {subject?.reference && <UiNode as="small"><UserText>{subject.reference}</UserText></UiNode>}
        </UiNode>

        <UiNode as="div" className="scan-history-workbench">
            <UiNode as="section" className="scan-history-records" aria-label="Tarama Zaman Çizelgesi">
                <UiNode as="div" className="scan-history-list-head">
                    <UiNode as="h2">Tarama Zaman Çizelgesi</UiNode>
                    <UiNode as="span">{number(filtered.length, intlLocale())}</UiNode>
                </UiNode>
                <UiNode as="div" className="scan-history-table-wrap">
                    <UiNode as="table" className="scan-history-table">
                        <UiNode as="thead"><UiNode as="tr">
                            <UiNode as="th" scope="col">Tarama</UiNode>
                            <UiNode as="th" scope="col">Ark / Bölge</UiNode>
                            <UiNode as="th" scope="col">Kaynak</UiNode>
                            <UiNode as="th" scope="col">Tarih</UiNode>
                            <UiNode as="th" scope="col">Bütünlük</UiNode>
                        </UiNode></UiNode>
                        <UiNode as="tbody">
                            {filtered.map((scan, index) => <UiNode as="tr" key={scan.id} data-selected={scan.id === selectedScan?.id}
                                onDoubleClick={() => { if (scan.storage_path) setViewerScan(scan); }}>
                                <UiNode as="th" scope="row">
                                    <UiNode as="button" type="button" aria-pressed={scan.id === selectedScan?.id} {...tableRowNavigation(filtered, index, selectedScan?.id, setSelectedScanId)} onClick={() => setSelectedScanId(scan.id)}>
                                        <CadIcon name="scan" size={16}/><UserText>{scan.scan_ref}</UserText>
                                    </UiNode>
                                </UiNode>
                                <UiNode as="td">{archLabel(scan.arch)}</UiNode>
                                <UiNode as="td">{scan.scan_origin === "laboratory" ? uiText("Laboratuvar") : uiText("Klinik")}{scan.demo_mode && <UiNode as="small" className="scan-history-demo">SENTETİK DEMO</UiNode>}</UiNode>
                                <UiNode as="td"><UserText>{fmt(scan.captured_at, intlLocale())}</UserText></UiNode>
                                <UiNode as="td">{scan.completeness_score == null ? "—" : <UiMessage source="%{0}" values={[scan.completeness_score]} userValues={[]}/>}</UiNode>
                            </UiNode>)}
                            {!filtered.length && <UiNode as="tr"><UiNode as="td" colSpan={5} className="scan-history-empty">
                                {scans.length === 0 ? "Henüz tarama kaydı yok" : "Bu filtrede tarama yok"}
                                {scans.length > 0 && <UiNode as="button" type="button" onClick={() => { setArch("all"); setOrigin("all"); }}>Filtreleri Temizle</UiNode>}
                            </UiNode></UiNode>}
                        </UiNode>
                    </UiNode>
                </UiNode>
            </UiNode>
            {selectedScan && <UiNode as="aside" className="scan-history-inspector" aria-label="Tarama">
                <UiNode as="h2"><UserText>{selectedScan.scan_ref}</UserText></UiNode>
                {selectedScan.file_name && <UiNode as="p" className="scan-history-file"><CadIcon name="file" size={15}/><UserText>{selectedScan.file_name}</UserText></UiNode>}
                <UiNode as="div" className="scan-history-actions">
                    {selectedScan.storage_path && <UiNode as="button" type="button" onClick={() => setViewerScan(selectedScan)}><CadIcon name="iso" size={16}/>3D Aç</UiNode>}
                    {canDesign && selectedScan.case_id && <Link href={`/design?case=${encodeURIComponent(selectedScan.case_id)}`}>CAD ile Aç</Link>}
                </UiNode>
                <UiNode as="dl" className="scan-history-properties">
                    <Metric label="Tarayıcı markası" value={selectedScan.scanner_brand || "—"}/>
                    <Metric label="Model" value={selectedScan.scanner_model || "—"}/>
                    <Metric label="Tarama amacı" value={selectedScan.scan_purpose ? purposeLabel(selectedScan.scan_purpose) : "—"}/>
                    <Metric label="RMS" value={selectedScan.occlusion_rms_mm == null ? "—" : `${selectedScan.occlusion_rms_mm} mm`}/>
                    <Metric label="Mesh noktası" value={selectedScan.mesh_points == null ? "—" : number(selectedScan.mesh_points, intlLocale())}/>
                    <Metric label="Üçgen" value={selectedScan.triangle_count == null ? "—" : number(selectedScan.triangle_count, intlLocale())}/>
                    <Metric label="Renk" value={selectedScan.shade_reference ?? "—"}/>
                </UiNode>
                <MetricJson metrics={selectedScan.metrics}/>
                {selectedScan.notes && <UiNode as="p" className="scan-history-notes"><UserText>{selectedScan.notes}</UserText></UiNode>}
                {comparison && <UiNode as="details" className="scan-history-comparison">
                    <UiNode as="summary">Tarama Karşılaştırması</UiNode>
                    <UiNode as="p"><UserText>{comparison.older.scan_ref} → {comparison.newest.scan_ref}</UserText></UiNode>
                    <UiNode as="dl" className="scan-history-properties">
                        <Delta label="Tarama bütünlüğü" oldValue={comparison.older.completeness_score} newValue={comparison.newest.completeness_score} unit="%"/>
                        <Delta label="Oklüzyon RMS" oldValue={comparison.older.occlusion_rms_mm} newValue={comparison.newest.occlusion_rms_mm} unit=" mm"/>
                        <Delta label="Mesh noktası" oldValue={comparison.older.mesh_points} newValue={comparison.newest.mesh_points} unit=""/>
                        <UiNode as="div"><UiNode as="dt">Süre</UiNode><UiNode as="dd"><UiMessage source="{0} gün" values={[daysBetween(comparison.older.captured_at, comparison.newest.captured_at)]} userValues={[]}/></UiNode></UiNode>
                    </UiNode>
                    {comparison.newest.storage_path && comparison.older.storage_path && <UiNode as="button" type="button" onClick={() => setCompareOpen(true)}>3D Zaman Karşılaştırması</UiNode>}
                </UiNode>}
            </UiNode>}
        </UiNode>
    {viewerScan && viewerScan.storage_path && <ScanModelViewer scanId={viewerScan.id} bucket={viewerScan.storage_bucket} path={viewerScan.storage_path} fileName={viewerScan.file_name ?? viewerScan.scan_ref} scanRef={viewerScan.scan_ref} demoMode={viewerScan.demo_mode} onClose={() => setViewerScan(null)}/>}
    {compareOpen && comparison && comparison.older.storage_path && comparison.newest.storage_path && <ScanCompareViewer older={{ bucket: comparison.older.storage_bucket, path: comparison.older.storage_path, fileName: comparison.older.file_name ?? comparison.older.scan_ref, scanRef: comparison.older.scan_ref, capturedAt: comparison.older.captured_at, demoMode: comparison.older.demo_mode }} newer={{ bucket: comparison.newest.storage_bucket, path: comparison.newest.storage_path, fileName: comparison.newest.file_name ?? comparison.newest.scan_ref, scanRef: comparison.newest.scan_ref, capturedAt: comparison.newest.captured_at, demoMode: comparison.newest.demo_mode }} onClose={() => setCompareOpen(false)}/>}
  </UiNode>;
}
function Metric({ label, value }: { label: string; value: string }) {
    return <UiNode as="div"><UiNode as="dt">{label}</UiNode><UiNode as="dd"><UserText>{value}</UserText></UiNode></UiNode>;
}
function Delta({ label, oldValue, newValue, unit }: { label: string; oldValue: number | null; newValue: number | null; unit: string }) {
    const difference = oldValue != null && newValue != null ? newValue - oldValue : null;
    return <UiNode as="div">
        <UiNode as="dt">{label}</UiNode>
        <UiNode as="dd">
            {newValue != null ? <UserText>{newValue}{unit}</UserText> : "—"}
            {difference != null && <UiNode as="small"><UserText> ({difference > 0 ? "+" : ""}{Number.isInteger(difference) ? difference : difference.toFixed(3)}{unit})</UserText></UiNode>}
        </UiNode>
    </UiNode>;
}
function MetricJson({ metrics }: { metrics: Record<string, unknown> | null }) {
    if (!metrics || !Object.keys(metrics).length) return null;
    return <UiNode as="details" className="scan-history-comparison">
        <UiNode as="summary">Tarama kontrolü</UiNode>
        <UiNode as="dl" className="scan-history-properties">
            {Object.entries(metrics).slice(0, 8).map(([key, value]) => <Metric key={key} label={prettyKey(key)} value={String(value)}/>)}
        </UiNode>
    </UiNode>;
}
function prettyKey(k: string) { return k.replaceAll("_", " ").replace(/\b\w/g, m => m.toUpperCase()); }
function purposeLabel(v: string) {
    return ({
        clinical: "Klinik",
        intraoral: "Ağız içi",
        preop: "Tedavi öncesi",
        working_model: "Çalışma modeli",
        master_model: "Ana model",
        antagonist: "Karşıt çene",
        bite: "Kapanış",
        die: "Preparasyon",
        waxup: "Mum model",
        verification: "Doğrulama",
        design_reference: "Tasarım referansı",
        other: "Diğer"
    } as Record<string, string>)[v] ?? v.replaceAll("_", " ");
}
function archLabel(v: string) { return ({ upper: "Üst ark", lower: "Alt ark", bite: "Kapanış", full: "Tam ark", tooth: "Tek diş", other: "Diğer" } as Record<string, string>)[v] ?? v; }
function fmt(v: string, localeTag: string = "tr-TR") {
    try {
        return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(v));
    }
    catch {
        return v;
    }
}
function number(v: number, localeTag: string = "tr-TR") { return new Intl.NumberFormat(localeTag).format(v); }
function daysBetween(a: string, b: string) { return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000)); }

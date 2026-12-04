"use client";

import { useEffect, useState } from "react";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import DentayaIcon from "@/app/DentayaIcon";
import Link from "@/lib/i18n/UiLink";
import UiNode from "@/lib/i18n/UiNode";
import UserText from "@/lib/i18n/UserText";
import { useTranslation } from "@/lib/i18n";
import { dueLabel, homeStatus, localDay } from "@/lib/home-dashboard";
import { supabase } from "@/lib/supabase";
import "@/app/workspace-desktop.css";
import "@/app/workspace-home-rc64.css";

const copyFor = (turkish: boolean) => turkish ? {
    laboratory: "Laboratuvar", queue: "İş Yöneticisi", production: "Üretim ve kalite kontrol",
    designs: "Açık tasarımlar", active: "Açık işler", approval: "Onay bekleyen",
    overdue: "Geciken işler", today: "Bugün teslim", dispatch: "Teslimata hazır ve yolda",
    case: "Vaka", restoration: "Restorasyon", status: "Aşama", due: "Termin",
    empty: "Bu görünümde kayıt yok.", loading: "Üretim özeti yükleniyor…",
    error: "Üretim özeti yüklenemedi.", retry: "Yeniden dene",
} : {
    laboratory: "Laboratory", queue: "Job Manager", production: "Production and quality control",
    designs: "Open designs", active: "Open jobs", approval: "Awaiting approval",
    overdue: "Overdue jobs", today: "Due today", dispatch: "Ready for delivery and in transit",
    case: "Case", restoration: "Restoration", status: "Stage", due: "Due",
    empty: "No records in this view.", loading: "Loading the production summary…",
    error: "The production summary could not be loaded.", retry: "Retry",
};

async function loadLaboratoryHome(orgId: string, day: string, signal: AbortSignal) {
    const { data: org, error } = await supabase.from("organizations").select("demo_mode")
        .eq("id", orgId).eq("org_type", "laboratory").abortSignal(signal).maybeSingle();
    if (error || !org) throw error ?? new Error("LABORATORY_UNAVAILABLE");
    const demo = org.demo_mode === true;
    const visibleCases = () => supabase.from("cases").select("id,case_number,title,status,due_date")
        .eq("lab_org_id", orgId).eq("demo_mode", demo);
    const openCount = () => supabase.from("cases").select("id", { head: true, count: "exact" })
        .eq("lab_org_id", orgId).eq("demo_mode", demo).not("status", "in", "(delivered,cancelled)");
    const [production, deliveries, active, design, approval, overdue, today] = await Promise.all([
        visibleCases().in("status", ["production", "qc"]).order("due_date", { nullsFirst: false }).limit(10).abortSignal(signal),
        visibleCases().in("status", ["ready", "shipped"]).order("due_date", { nullsFirst: false }).limit(10).abortSignal(signal),
        openCount().abortSignal(signal),
        openCount().eq("status", "design").abortSignal(signal),
        openCount().eq("status", "approval").abortSignal(signal),
        openCount().lt("due_date", day).abortSignal(signal),
        openCount().eq("due_date", day).abortSignal(signal),
    ]);
    const failure = [production, deliveries, active, design, approval, overdue, today].find(result => result.error)?.error;
    if (failure) throw failure;
    return {
        counts: { active: active.count, design: design.count, approval: approval.count, overdue: overdue.count, today: today.count },
        production: production.data ?? [],
        deliveries: deliveries.data ?? [],
    };
}

type LaboratoryData = Awaited<ReturnType<typeof loadLaboratoryHome>>;

export default function LaboratoryHome() {
    const { workspace } = useWorkspaceSession();
    const { locale, t, intlLocale } = useTranslation();
    const copy = copyFor(locale === "tr");
    const [snapshot, setSnapshot] = useState<LaboratoryData | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const laboratoryId = workspace?.type === "laboratory" ? workspace.id : null;
    const today = localDay();

    useEffect(() => {
        if (!laboratoryId) return;
        const controller = new AbortController();
        void loadLaboratoryHome(laboratoryId, today, controller.signal).then(
            data => { if (!controller.signal.aborted) setSnapshot(data); },
            () => { if (!controller.signal.aborted) setFailed(true); },
        );
        const retry = () => { setFailed(false); setAttempt(value => value + 1); };
        window.addEventListener("dentaya-network-restored", retry);
        return () => {
            controller.abort();
            window.removeEventListener("dentaya-network-restored", retry);
        };
    }, [attempt, laboratoryId, today]);

    const metrics = [
        [copy.active, snapshot?.counts.active], [copy.designs, snapshot?.counts.design],
        [copy.approval, snapshot?.counts.approval], [copy.overdue, snapshot?.counts.overdue],
        [copy.today, snapshot?.counts.today],
    ] as const;
    const panels = snapshot ? [
        { name: copy.production, rows: snapshot.production, id: "rc64-lab-production", icon: "case" },
        { name: copy.dispatch, rows: snapshot.deliveries, id: "rc64-lab-dispatch", icon: "logistics" },
    ] as const : [];

    return <UiNode as="main" className="desktop-workspace-home workspace-home-rc64" aria-busy={!snapshot && !failed} translateChildren={false}>
        <UiNode as="header" translateChildren={false} className="desktop-home-toolbar">
            <UiNode as="div" translateChildren={false} className="desktop-home-heading">
                <DentayaIcon name="lab" size={20}/>
                <UiNode as="h1" translateChildren={false}>{copy.laboratory}</UiNode><UiNode as="span" translateChildren={false} className="desktop-home-divider" aria-hidden="true"/>
                <UiNode as="span" translateChildren={false} className="desktop-home-org-name"><UserText>{workspace?.name}</UserText></UiNode>
            </UiNode>
            <Link className="desktop-home-button" href="/lab" translateChildren={false}>{copy.queue}</Link>
        </UiNode>
        <UiNode as="div" translateChildren={false} className="desktop-home-counters">
            {metrics.map(([label, value]) => <UiNode as="span" translateChildren={false} className="desktop-home-counter" key={label}>{label}<UiNode as="strong" translateChildren={false}>{value ?? "—"}</UiNode></UiNode>)}
        </UiNode>
        {failed && <UiNode as="div" translateChildren={false} className="desktop-home-error" role="alert">
            <UiNode as="p" translateChildren={false}>{copy.error}</UiNode><UiNode as="button" translateChildren={false} type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{copy.retry}</UiNode>
        </UiNode>}
        {!failed && !snapshot && <UiNode as="p" translateChildren={false} className="workspace-home-empty" role="status">{copy.loading}</UiNode>}
        {snapshot && <UiNode as="div" translateChildren={false} className="workspace-home-panels">
            {panels.map(panel => <UiNode as="section" translateChildren={false} className="desktop-home-records" key={panel.id} aria-labelledby={panel.id}>
                <UiNode as="div" translateChildren={false} className="desktop-home-panel-heading"><DentayaIcon name={panel.icon} size={16}/><UiNode as="h2" translateChildren={false} id={panel.id}>{panel.name}</UiNode></UiNode>
                {panel.rows.length ? <UiNode as="div" translateChildren={false} className="desktop-home-table-scroll">
                    <UiNode as="table" translateChildren={false} className="desktop-home-table workspace-home-case">
                        <UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}><UiNode as="th" translateChildren={false} scope="col">{copy.case}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.restoration}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.status}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.due}</UiNode></UiNode></UiNode>
                        <UiNode as="tbody" translateChildren={false}>{panel.rows.map(row => <UiNode as="tr" translateChildren={false} key={row.id}>
                            <UiNode as="td" translateChildren={false}><Link className="workspace-home-ref" href={`/cases/${row.id}`}><UserText>{row.case_number}</UserText></Link></UiNode>
                            <UiNode as="td" translateChildren={false}><UserText>{row.title}</UserText></UiNode>
                            <UiNode as="td" translateChildren={false}>{t(homeStatus(row.status))}</UiNode>
                            <UiNode as="td" translateChildren={false}>{row.due_date ? dueLabel(row.due_date, intlLocale()) : "—"}</UiNode>
                        </UiNode>)}</UiNode>
                    </UiNode>
                </UiNode> : <UiNode as="p" translateChildren={false} className="workspace-home-empty">{copy.empty}</UiNode>}
            </UiNode>)}
        </UiNode>}
    </UiNode>;
}

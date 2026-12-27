"use client";

import { useEffect, useState } from "react";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import DentayaIcon from "@/app/DentayaIcon";
import Link from "@/lib/i18n/UiLink";
import UiNode from "@/lib/i18n/UiNode";
import UserText from "@/lib/i18n/UserText";
import { useTranslation } from "@/lib/i18n";
import { dueLabel, homeStatus, localDay } from "@/lib/home-dashboard";
import { canAccessWorkspaceRoute } from "../../../electron/workspace-policy.cjs";
import { supabase } from "@/lib/supabase";
import "./laboratory-production.css";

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
    const [work, production, deliveries, active, design, approval, overdue, today] = await Promise.all([
        visibleCases().in("status", ["accepted","design","approval"]).order("due_date", { nullsFirst: false }).limit(18).abortSignal(signal),
        visibleCases().in("status", ["production", "qc"]).order("due_date", { nullsFirst: false }).limit(10).abortSignal(signal),
        visibleCases().in("status", ["ready", "shipped"]).order("due_date", { nullsFirst: false }).limit(10).abortSignal(signal),
        openCount().abortSignal(signal),
        openCount().eq("status", "design").abortSignal(signal),
        openCount().eq("status", "approval").abortSignal(signal),
        openCount().lt("due_date", day).abortSignal(signal),
        openCount().eq("due_date", day).abortSignal(signal),
    ]);
    const failure = [work, production, deliveries, active, design, approval, overdue, today].find(result => result.error)?.error;
    if (failure) throw failure;
    return {
        counts: { active: active.count, design: design.count, approval: approval.count, overdue: overdue.count, today: today.count },
        work: work.data ?? [],
        production: production.data ?? [],
        deliveries: deliveries.data ?? [],
    };
}

type LaboratoryData = Awaited<ReturnType<typeof loadLaboratoryHome>>;

export default function LaboratoryHome() {
    const { workspace } = useWorkspaceSession();
    const { locale, t, intlLocale } = useTranslation();
    const copy = copyFor(locale === "tr");
    const [record, setRecord] = useState<{ laboratoryId: string; summary: LaboratoryData } | null>(null);
    const [failedId, setFailedId] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const laboratoryId = workspace?.type === "laboratory" ? workspace.id : null;
    const today = localDay();
    const snapshot = record?.laboratoryId === laboratoryId ? record?.summary : null;
    const failed = Boolean(laboratoryId && failedId === laboratoryId);

    useEffect(() => {
        if (!laboratoryId) return;
        const controller = new AbortController();
        void loadLaboratoryHome(laboratoryId, today, controller.signal).then(
            summary => { if (!controller.signal.aborted) setRecord({ laboratoryId, summary }); },
            () => { if (!controller.signal.aborted) setFailedId(laboratoryId); },
        );
        const retry = () => { setFailedId(null); setAttempt(value => value + 1); };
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
        { name: [t("Kabul"),t("Tasarım"),t("Onay")].join(" · "), rows: snapshot.work, id: "lab-design-queue", icon: "design" },
        { name: copy.production, rows: snapshot.production, id: "rc64-lab-production", icon: "case" },
        { name: copy.dispatch, rows: snapshot.deliveries, id: "rc64-lab-dispatch", icon: "logistics" },
    ] as const : [];

    return (
        <UiNode as="main" className="lab-production" aria-busy={!snapshot && !failed} translateChildren={false}>
            <UiNode as="header" className="lab-production-header" translateChildren={false}>
                <DentayaIcon name="lab" size={18}/>
                <UiNode as="h1">{copy.laboratory}</UiNode>
                <UiNode as="span"><UserText>{workspace?.name}</UserText></UiNode>
                <UiNode as="button" type="button" className="lab-production-button"
                    onClick={() => { setFailedId(null); setAttempt(value => value + 1); }}>{t("Yenile")}</UiNode>
                {workspace && canAccessWorkspaceRoute(workspace,"/design") &&
                    <Link className="lab-production-button" href="/design" translateChildren={false}>{t("CAD İş Merkezi")}</Link>}
                <Link className="lab-production-button" href="/lab" translateChildren={false}>{copy.queue}</Link>
            </UiNode>
            {failed && <UiNode as="div" className="lab-production-message" role="alert" translateChildren={false}>
                <UiNode as="p">{copy.error}</UiNode>
                <UiNode as="button" type="button" className="lab-production-button"
                    onClick={() => { setFailedId(null); setAttempt(value => value + 1); }}>{copy.retry}</UiNode>
            </UiNode>}
            {!failed && !snapshot && <UiNode as="p" className="lab-production-message" role="status">{copy.loading}</UiNode>}
            {snapshot && <UiNode as="div" className="lab-production-floor" translateChildren={false}>
                {panels.map(panel => (
                    <UiNode as="section" key={panel.id} aria-labelledby={panel.id} translateChildren={false}>
                        <UiNode as="h2" id={panel.id} translateChildren={false}><DentayaIcon name={panel.icon} size={16}/>{panel.name}<UiNode as="span" className="lab-queue-size">{panel.rows.length}</UiNode></UiNode>
                        <UiNode as="div" className="lab-production-table-scroll" translateChildren={false}>
                            <UiNode as="table" translateChildren={false}>
                                <UiNode as="thead"><UiNode as="tr">
                                    <UiNode as="th" scope="col">{copy.case}</UiNode>
                                    <UiNode as="th" scope="col">{copy.restoration}</UiNode>
                                    <UiNode as="th" scope="col">{copy.status}</UiNode>
                                    <UiNode as="th" scope="col">{copy.due}</UiNode>
                                </UiNode></UiNode>
                                <UiNode as="tbody" translateChildren={false}>{panel.rows.map(row => (
                                    <UiNode as="tr" key={row.id} translateChildren={false}>
                                        <UiNode as="td" translateChildren={false}><Link href={`/cases/${row.id}`}><UserText>{row.case_number}</UserText></Link></UiNode>
                                        <UiNode as="td"><UserText>{row.title}</UserText></UiNode>
                                        <UiNode as="td"><UiNode as="span" className="lab-production-step">{t(homeStatus(row.status))}</UiNode></UiNode>
                                        <UiNode as="td" data-overdue={Boolean(row.due_date && row.due_date < today)}>
                                            {row.due_date ? dueLabel(row.due_date, intlLocale()) : "—"}
                                        </UiNode>
                                    </UiNode>
                                ))}</UiNode>
                            </UiNode>
                            {!panel.rows.length && <UiNode as="p" className="lab-production-message">{copy.empty}</UiNode>}
                        </UiNode>
                    </UiNode>
                ))}
            </UiNode>}
            <UiNode as="footer" className="lab-production-status" translateChildren={false}>
                {metrics.map(([label, value]) => <UiNode as="span" key={label}>{label}<UiNode as="strong">{value ?? "—"}</UiNode></UiNode>)}
            </UiNode>
        </UiNode>
    );
}

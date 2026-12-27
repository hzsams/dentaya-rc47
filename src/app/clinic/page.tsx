"use client";
import { canManageClinicRecords } from "../../../electron/workspace-policy.cjs";

import { useEffect, useState } from "react";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import DentayaIcon from "@/app/DentayaIcon";
import NotificationCenter from "@/app/NotificationCenter";
import Link from "@/lib/i18n/UiLink";
import UiNode from "@/lib/i18n/UiNode";
import UserText from "@/lib/i18n/UserText";
import { useTranslation } from "@/lib/i18n";
import { dateKey, shiftDate } from "@/lib/appointment-planner";
import { dueLabel, homeStatus } from "@/lib/home-dashboard";
import { supabase } from "@/lib/supabase";
import "@/app/workspace-desktop.css";
import "@/app/workspace-home-rc64.css";
import "./clinic-workspace.css";

const clinicCopy = {
    name: "Klinik",
    previous: "Önceki gün", next: "Sonraki gün", today: "Bugün", refresh: "Yenile",
    patients: "Hastalar",
    calendar: "Randevular",
    todaysCalendar: "Bugünkü randevular",
    openCases: "Aktif vakalar",
    approvals: "Onay bekliyor",
    waiting: "Çalışma alanı yükleniyor…",
    retry: "Yeniden dene",
    failure: "Klinik özeti yüklenemedi.",
    recent: "Son çalışılan vakalar",
    emptyCalendar: "Bugün için randevu yok.",
    emptyCases: "Vaka bulunamadı.",
    time: "Saat",
    patient: "Hasta",
    treatment: "İşlem",
    case: "Vaka",
    status: "Durum",
    due: "Termin",
};
const englishCopy: typeof clinicCopy = {
    name: "Clinic",
    previous: "Previous day", next: "Next day", today: "Today", refresh: "Refresh",
    patients: "Patients",
    calendar: "Appointments",
    todaysCalendar: "Today's appointments",
    openCases: "Active cases",
    approvals: "Awaiting approval",
    waiting: "Loading workspace…",
    retry: "Retry",
    failure: "The clinic summary could not be loaded.",
    recent: "Recent cases",
    emptyCalendar: "No appointments scheduled today.",
    emptyCases: "No cases found.",
    time: "Time",
    patient: "Patient",
    treatment: "Procedure",
    case: "Case",
    status: "Status",
    due: "Due",
};

type ClinicData = Awaited<ReturnType<typeof loadClinicDay>>;

async function loadClinicDay(organizationId: string, today: string, canReadCalendar: boolean, signal: AbortSignal) {
    const { data: organization, error } = await supabase.from("organizations").select("demo_mode")
        .eq("id", organizationId).eq("org_type", "clinic").abortSignal(signal).maybeSingle();
    if (error || !organization) throw error ?? new Error("CLINIC_UNAVAILABLE");
    const demo = organization.demo_mode === true;
    const caseCount = () => supabase.from("cases").select("id", { count: "exact", head: true })
        .eq("clinic_org_id", organizationId).eq("demo_mode", demo);
    const appointments = (countOnly: boolean) => supabase.from("appointments")
        .select("id,patient_id,appointment_type,scheduled_at,duration_minutes,status,patients!inner(id)", { count: countOnly ? "exact" : undefined, head: countOnly })
        .eq("organization_id", organizationId)
        .eq("patients.owning_org_id", organizationId).eq("patients.demo_mode", demo)
        .neq("status", "cancelled")
        .gte("scheduled_at", new Date(today + "T00:00:00").toISOString())
        .lt("scheduled_at", new Date(shiftDate(today, 1) + "T00:00:00").toISOString());
    const [calendar, calendarCount, recent, active, approvals, patients] = await Promise.all([
        canReadCalendar ? appointments(false).order("scheduled_at").limit(12).abortSignal(signal) : {data: [], error: null},
        canReadCalendar ? appointments(true).abortSignal(signal) : {count: null, error: null},
        supabase.from("cases").select("id,case_number,title,status,due_date")
            .eq("clinic_org_id", organizationId).eq("demo_mode", demo)
            .order("updated_at", { ascending: false }).limit(10).abortSignal(signal),
        caseCount().not("status", "in", "(delivered,cancelled)").abortSignal(signal),
        caseCount().eq("status", "approval").abortSignal(signal),
        supabase.from("patients").select("id", { count: "exact", head: true })
            .eq("owning_org_id", organizationId).eq("demo_mode", demo).abortSignal(signal),
    ]);
    const failure = calendar.error ?? calendarCount.error ?? recent.error ?? active.error ?? approvals.error ?? patients.error;
    if (failure) throw failure;

    const patientIds = [...new Set((calendar.data ?? []).map(row => row.patient_id))];
    const names = new Map<string, string>();
    if (patientIds.length) {
        const { data, error } = await supabase.from("patients").select("id,first_name,last_name")
            .eq("owning_org_id", organizationId).eq("demo_mode", demo).in("id", patientIds).abortSignal(signal);
        if (error) throw error;
        for (const row of data ?? []) names.set(row.id, `${row.first_name} ${row.last_name}`);
    }
    return {
        clinicId: organizationId, day: today, canReadCalendar,
        appointments: (calendar.data ?? []).filter(row => names.has(row.patient_id)),
        appointmentCount: calendarCount.count,
        recent: recent.data ?? [],
        openCount: active.count,
        approvals: approvals.count,
        patients: patients.count,
        names,
    };
}

export default function ClinicWorkspacePage() {
    const { workspace } = useWorkspaceSession();
    const { locale, t, intlLocale } = useTranslation();
    const copy = locale === "tr" ? clinicCopy : englishCopy;
    const [record, setSnapshot] = useState<ClinicData | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const clinicId = workspace?.type === "clinic" ? workspace.id : null;
    const [selectedDay, setSelectedDay] = useState<string | null>(null);
    const canReadCalendar = canManageClinicRecords(workspace);
    const today = (canReadCalendar && selectedDay) || dateKey();
    const snapshot = record?.clinicId === clinicId && record.day === today && record.canReadCalendar === canReadCalendar ? record : null;
    function chooseDay(day: string | null) {
        setSelectedDay(day);
        setFailed(false);
    }

    useEffect(() => {
        if (!clinicId) return;
        const controller = new AbortController();
        void loadClinicDay(clinicId, today, canReadCalendar, controller.signal).then(
            data => { if (!controller.signal.aborted) setSnapshot(data); },
            () => { if (!controller.signal.aborted) setFailed(true); },
        );
        const retry = () => { setFailed(false); setAttempt(value => value + 1); };
        window.addEventListener("dentaya-network-restored", retry);
        return () => {
            controller.abort();
            window.removeEventListener("dentaya-network-restored", retry);
        };
    }, [attempt, clinicId, today, canReadCalendar]);

    const calendarLabel = selectedDay ? copy.calendar : copy.todaysCalendar;
    const metrics = [
        [copy.patients, snapshot?.patients], ...(canReadCalendar ? [[calendarLabel, snapshot?.appointmentCount] as const] : []),
        [copy.openCases, snapshot?.openCount], [copy.approvals, snapshot?.approvals],
    ] as const;
    const timeFormatter = new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" });
    const dayLabel = new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "long", weekday: "long" }).format(new Date(today + "T12:00:00"));

    return <UiNode as="main" className="desktop-workspace-home workspace-home-rc64 clinic-desktop" aria-busy={!snapshot && !failed} translateChildren={false}>
        <UiNode as="header" translateChildren={false} className="desktop-home-toolbar">
            <UiNode as="div" translateChildren={false} className="desktop-home-heading">
                <DentayaIcon name="clinic" size={20}/>
                <UiNode as="h1" translateChildren={false}>{copy.name}</UiNode><UiNode as="span" translateChildren={false} className="desktop-home-divider" aria-hidden="true"/>
                <UiNode as="span" translateChildren={false} className="desktop-home-org-name"><UserText>{workspace?.name}</UserText></UiNode>
            </UiNode>
            <UiNode as="div" className="clinic-actions" translateChildren={false}>
                <Link href="/patients" translateChildren={false}>{copy.patients}</Link>
                <Link href="/cases">{t("Vakalar")}</Link>
                <UiNode as="button" type="button" translateChildren={false}
                    onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{copy.refresh}</UiNode>
                <NotificationCenter/>
            </UiNode>
        </UiNode>
        {failed && <UiNode as="div" translateChildren={false} className="desktop-home-error" role="alert">
            <UiNode as="p" translateChildren={false}>{copy.failure}</UiNode><UiNode as="button" translateChildren={false} type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{copy.retry}</UiNode>
        </UiNode>}
        {!failed && !snapshot && <UiNode as="p" translateChildren={false} className="workspace-home-empty" role="status">{copy.waiting}</UiNode>}
        {snapshot && <UiNode as="div" translateChildren={false} className="workspace-home-panels">
            {canReadCalendar && <UiNode as="section" translateChildren={false} className="desktop-home-records clinic-agenda" aria-labelledby="rc64-clinic-day">
                <UiNode as="div" translateChildren={false} className="desktop-home-panel-heading">
                    <DentayaIcon name="calendar" size={16}/><UiNode as="h2" translateChildren={false} id="rc64-clinic-day">{calendarLabel}</UiNode>
                    <UiNode as="div" className="clinic-date-controls" translateChildren={false}>
                        <UiNode as="button" type="button" aria-label={copy.previous} onClick={() => chooseDay(shiftDate(today,-1))}>‹</UiNode>
                        <UiNode as="button" type="button" aria-pressed={!selectedDay} onClick={() => chooseDay(null)}>{copy.today}</UiNode>
                        <UiNode as="button" type="button" aria-label={copy.next} onClick={() => chooseDay(shiftDate(today,1))}>›</UiNode>
                    </UiNode>
                    <UiNode as="time" translateChildren={false} dateTime={today} className="clinic-agenda-date">{dayLabel}</UiNode>
                    <Link className="desktop-home-tag" href={selectedDay ? "/appointments?day=" + today : "/appointments"} translateChildren={false}>{copy.calendar}</Link>
                </UiNode>
                {snapshot.appointments.length ? <UiNode as="div" translateChildren={false} className="desktop-home-table-scroll">
                    <UiNode as="table" translateChildren={false} className="desktop-home-table">
                        <UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}><UiNode as="th" translateChildren={false} scope="col">{copy.time}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.patient}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.treatment}</UiNode></UiNode></UiNode>
                        <UiNode as="tbody" translateChildren={false}>{snapshot.appointments.map(row => <UiNode as="tr" translateChildren={false} key={row.id}>
                            <UiNode as="td" translateChildren={false}><UiNode as="time" translateChildren={false} dateTime={row.scheduled_at}>{timeFormatter.format(new Date(row.scheduled_at))}
                                {row.duration_minutes > 0 && ' – ' + timeFormatter.format(new Date(Date.parse(row.scheduled_at) + row.duration_minutes * 60000))}
                            </UiNode></UiNode>
                            <UiNode as="td" translateChildren={false}><UserText>{snapshot.names.get(row.patient_id)}</UserText></UiNode>
                            <UiNode as="td" translateChildren={false}><UserText>{row.appointment_type}</UserText></UiNode>
                        </UiNode>)}</UiNode>
                    </UiNode>
                </UiNode> : <UiNode as="p" translateChildren={false} className="workspace-home-empty">{selectedDay ? t("Bu görünümde randevu yok") : copy.emptyCalendar}</UiNode>}
            </UiNode>}
            <UiNode as="section" translateChildren={false} className="desktop-home-records" aria-labelledby="rc64-clinic-cases">
                <UiNode as="div" translateChildren={false} className="desktop-home-panel-heading"><DentayaIcon name="case" size={16}/><UiNode as="h2" translateChildren={false} id="rc64-clinic-cases">{copy.recent}</UiNode></UiNode>
                {snapshot.recent.length ? <UiNode as="div" translateChildren={false} className="desktop-home-table-scroll">
                    <UiNode as="table" translateChildren={false} className="desktop-home-table workspace-home-case">
                        <UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}><UiNode as="th" translateChildren={false} scope="col">{copy.case}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.treatment}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.status}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.due}</UiNode></UiNode></UiNode>
                        <UiNode as="tbody" translateChildren={false}>{snapshot.recent.map(row => <UiNode as="tr" translateChildren={false} key={row.id}>
                            <UiNode as="td" translateChildren={false}><Link className="workspace-home-ref" href={`/cases/${row.id}`}><UserText>{row.case_number}</UserText></Link></UiNode>
                            <UiNode as="td" translateChildren={false}><UserText>{row.title}</UserText></UiNode>
                            <UiNode as="td" translateChildren={false}>{t(homeStatus(row.status))}</UiNode>
                            <UiNode as="td" translateChildren={false}>{row.due_date ? dueLabel(row.due_date, intlLocale()) : "—"}</UiNode>
                        </UiNode>)}</UiNode>
                    </UiNode>
                </UiNode> : <UiNode as="p" translateChildren={false} className="workspace-home-empty">{copy.emptyCases}</UiNode>}
            </UiNode>
        </UiNode>}
        <UiNode as="footer" translateChildren={false} className="desktop-home-counters">
            {metrics.map(([label, value]) => <UiNode as="span" translateChildren={false} className="desktop-home-counter" key={label}>{label}<UiNode as="strong" translateChildren={false}>{value ?? "—"}</UiNode></UiNode>)}
        </UiNode>
    </UiNode>;
}

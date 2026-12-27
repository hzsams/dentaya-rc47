"use client";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { canManageClinicRecords } from "../../../electron/workspace-policy.cjs";
import { consumeAyaAppointmentDraft } from "@/lib/aya-appointment-draft";
import { appointmentWorkspaceText } from "@/lib/i18n/appointment-workspace";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import { appointmentDateTime, calendarFile, conflicts, dateKey, filterAppointments, freeTimes, isActiveAppointment, shiftDate, timeKey, weekDays } from '@/lib/appointment-planner';
import ConnectionStatus from "@/app/ConnectionStatus";
import DentayaIcon from "@/app/DentayaIcon";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import "./appointment-planner.css";
import { requestIdentity, type RequestIdentity } from "@/lib/workflow-safety";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
type Org = {
    demo_mode: boolean;
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
};
type Patient = {
    id: string;
    external_ref: string | null;
    first_name: string;
    last_name: string;
};
type Appointment = {
    id: string;
    organization_id: string;
    patient_id: string;
    appointment_type: string;
    scheduled_at: string;
    duration_minutes: number;
    status: string;
    notes: string | null;
    created_at: string;
    updated_at: string;
};
type Form = {
    patientId: string;
    type: string;
    date: string;
    time: string;
    duration: string;
    notes: string;
};
const APPOINTMENT_STATUSES = {
    scheduled: "Planlandı",
    confirmed: "Onaylandı",
    completed: "Tamamlandı",
    cancelled: "İptal",
    no_show: "Gelmedi",
} as const;
const CALENDAR_LIMIT = 1000;
const EMPTY: Form = { patientId: "", type: "Kontrol", date: "", time: "10:00", duration: "30", notes: "" };
export default function AppointmentsPage() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const calendarCopy = appointmentWorkspaceText(locale);
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const { workspace } = useWorkspaceSession();
    const [hasClinicalRole, setHasClinicalRole] = useState(false);
    const [org, setOrg] = useState<Org | null>(null);
    const canEdit = hasClinicalRole && workspace?.id === org?.id && canManageClinicRecords(workspace);
    const [patients, setPatients] = useState<Patient[]>([]);
    const [patientCount, setPatientCount] = useState<number | null>(null);
    const [calendar, setCalendar] = useState<{ week: string; rows: Appointment[]; complete: boolean } | null>(null);
    const [failedWeek, setFailedWeek] = useState("");
    const [form, setForm] = useState<Form>(EMPTY);
    const [formBaseline,setFormBaseline]=useState(JSON.stringify(EMPTY));
    const [selectedDay, setSelectedDay] = useState(dateKey);
    const [editing, setEditing] = useState<Appointment | null>(null);
    const [query, setQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [typeFilter, setTypeFilter] = useState('');
    const days = useMemo(() => weekDays(selectedDay), [selectedDay]);
    const weekStart = days[0];
    const loadSequence = useRef(0);
    const [showCreate, setShowCreate] = useState(false);
    const [view, setView] = useState<"upcoming" | "today" | "all">("today");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const createLock = useRef(false);
    const modalRef = useRef<HTMLElement | null>(null);
    const appointmentRequestId = useRef<RequestIdentity | null>(null);
    const formOpen=useRef(false),formVersion=useRef(0),pageLive=useRef(true),activeScope=useRef('');
    const closeFormRef=useRef<()=>void>(()=>{});
    const dirty=showCreate&&JSON.stringify(form)!==formBaseline;
    useUnsavedChanges(dirty,locale);
    useEffect(() => {
        pageLive.current=true;
        async function init() {
            const { data: auth } = await supabase.auth.getSession();
            if(!pageLive.current)return;
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: membership, error: membershipError } = await getActiveMembership(user.id);
            if(!pageLive.current)return;
            if (!membership) {
                setNotice(membershipError ? dentayaError(membershipError) : "Aktif kurum bulunamadı.");
                setLoading(false);
                return;
            }
            const { data: orgData } = await supabase.from("organizations").select("id,name,org_type,demo_mode").eq("id", membership.organization_id).maybeSingle();
            if (!orgData) {
                setNotice("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            const current = orgData as Org;
            if(!pageLive.current)return;
            activeScope.current=current.id;
            setOrg(current);
            if (current.org_type !== "clinic") {
                setLoading(false);
                return;
            }
            if (!canManageClinicRecords({type: current.org_type, role: membership.role})) {
                setLoading(false);
                return;
            }
            setHasClinicalRole(true);
            const day = new URLSearchParams(window.location.search).get("day");
            if (day && appointmentDateTime(day,"12:00")) setSelectedDay(day);
        }
        void init();
        return ()=>{pageLive.current=false;activeScope.current='';};
    }, [router]);
    useEffect(() => {
        function recover() {
            if (canEdit && org?.org_type === "clinic") {
                void load(org, weekStart);
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
    }, [org, weekStart, canEdit]);
    useEffect(() => {
        if (!canEdit || org?.org_type !== 'clinic') return;
        let current = true;
        void load(org, weekStart).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [org, weekStart, canEdit]);
    function openForm(appointment:Appointment|null,time?:string,emptyPatient=false) {
        if (!canEdit || createLock.current || formOpen.current) return;
        const next:Form=appointment?{patientId:appointment.patient_id,type:appointment.appointment_type,date:dateKey(new Date(appointment.scheduled_at)),time:timeKey(appointment.scheduled_at),duration:String(appointment.duration_minutes),notes:appointment.notes??''}:{...EMPTY,date:selectedDay,patientId:emptyPatient?'':patients[0]?.id??'',...(time?{time}:{})};
        formOpen.current=true;formVersion.current++;appointmentRequestId.current=null;
        setEditing(appointment);setForm(next);setFormBaseline(JSON.stringify(next));setNotice('');setShowCreate(true);
    }
    const openAyaDraft = useEffectEvent(() => {
        const approved = consumeAyaAppointmentDraft();
        if (approved && canEdit && org?.org_type === 'clinic') openForm(null, undefined, true);
    });
    useEffect(() => { if (!loading) openAyaDraft(); }, [loading]);
    function openCreate() {openForm(null);}
    function edit(a: Appointment) {openForm(a);}
    function closeForm() {
        if(createLock.current)return;
        if(dirty&&!window.confirm(copy('Kaydedilmemiş değişiklikler var. Bu ekrandan ayrılmak istiyor musunuz?')))return;
        formOpen.current=false;formVersion.current++;setShowCreate(false);
    }
    useEffect(()=>{closeFormRef.current=closeForm;});
    function downloadCalendar(a: Appointment) { const url = URL.createObjectURL(new Blob([calendarFile(a)], { type: 'text/calendar' })); const link = document.createElement('a'); link.href = url; link.download = 'DentAYA-Randevu.ics'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    async function load(org: Org, day = dateKey()) {
        const seq = ++loadSequence.current;
        const days = weekDays(day);
        const [pr, ar] = await Promise.all([
            supabase.from("patients").select("id,external_ref,first_name,last_name", { count: "exact" }).eq("owning_org_id", org.id).eq("demo_mode", org.demo_mode === true).order("first_name").limit(300),
            supabase.from("appointments").select("id,organization_id,patient_id,appointment_type,scheduled_at,duration_minutes,status,notes,created_at,updated_at", { count: "exact" }).eq("organization_id", org.id).gte("scheduled_at", new Date(`${days[0]}T00:00:00`).toISOString()).lt("scheduled_at", new Date(`${shiftDate(days[6], 1)}T00:00:00`).toISOString()).order("scheduled_at", { ascending: true }).limit(CALENDAR_LIMIT),
        ]);
        if (seq !== loadSequence.current||!pageLive.current)
            return;
        if (pr.error || ar.error) {
            setFailedWeek(days[0]);
            setNotice(dentayaError(pr.error ?? ar.error, "Randevular yüklenemedi."));
            return;
        }
        const ps = (pr.data ?? []) as Patient[];
        setPatients(ps);
        setPatientCount(pr.count);
        const rows = (ar.data ?? []) as Appointment[];
        setCalendar({ week: days[0], rows, complete: ar.count == null ? rows.length < CALENDAR_LIMIT : rows.length === ar.count });
        setFailedWeek("");
        if(!formOpen.current)setForm(x => ({ ...x, patientId: x.patientId || ps[0]?.id || "" }));
    }
    const actualToday = dateKey();
    const patientMap = useMemo(() => new Map(patients.map(x => [x.id, x])), [patients]);
    const visibleCalendar = calendar?.week === weekStart ? calendar : null;
    const appointments = visibleCalendar?.rows ?? [];
    const now = new Date();
    const visible = filterAppointments(appointments, {
        day: selectedDay, view, now, query, status: statusFilter, type: typeFilter,
    }, patientMap);
    const todayCount = appointments.filter(a => dateKey(new Date(a.scheduled_at)) === selectedDay).length;
    const upcoming = appointments.filter(a => new Date(a.scheduled_at) >= now && isActiveAppointment(a.status)).length;
    const completed = appointments.filter(a => a.status === "completed").length;
    const typeOptions = [...new Set(appointments.map(a => a.appointment_type).concat(typeFilter ? [typeFilter] : []))]
        .sort((a, b) => a.localeCompare(b, intlLocale()));
    const hasFilters = Boolean(query.trim() || statusFilter || typeFilter);
    const openingsAvailable = visibleCalendar?.complete && failedWeek !== weekStart;
    const openings = openingsAvailable ? freeTimes(appointments, selectedDay) : [];
    function clearFilters() {
        setQuery('');
        setStatusFilter('');
        setTypeFilter('');
    }
    function selectDay(day: string) {
        setSelectedDay(day);
        setView('today');
    }
    async function create() {
        if (!canEdit || !org || createLock.current||!formOpen.current)
            return;
        if (!form.patientId || !patients.some(patient => patient.id === form.patientId)) {
            setNotice("Önce hasta seç.");
            return;
        }
        if (!form.date || !form.time) {
            setNotice("Randevu tarihi ve saati zorunlu.");
            return;
        }
        const duration = Number(form.duration);
        if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
            setNotice("Randevu süresi 5 ile 480 dakika arasında olmalı.");
            return;
        }
        const scheduled = appointmentDateTime(form.date, form.time);
        if (!scheduled) {
            setNotice("Geçerli bir randevu tarihi ve saati seç.");
            return;
        }
        if (!editing && scheduled.getTime() < Date.now() - 5 * 60 * 1000) {
            setNotice("Yeni randevu geçmiş bir saate oluşturulamaz.");
            return;
        }
        if (form.type.trim().length > 120) {
            setNotice("Randevu türü 120 karakterden uzun olamaz.");
            return;
        }
        if (form.notes.trim().length > 2000) {
            setNotice("Randevu notu 2000 karakterden uzun olamaz.");
            return;
        }
        createLock.current = true;
        const submittedVersion=formVersion.current,submittedScope=org.id;
        const current=()=>pageLive.current&&activeScope.current===submittedScope&&formVersion.current===submittedVersion&&formOpen.current;
        const identity = requestIdentity(appointmentRequestId.current, { org: org.id, editing: editing?.id, form });
        appointmentRequestId.current = identity;
        const requestId = identity.id;
        setBusy(true);
        setNotice("");
        try {
        const nearby = await supabase.from('appointments')
            .select('id,patient_id,scheduled_at,duration_minutes,status,client_request_id')
            .eq('organization_id', org.id).eq('patient_id', form.patientId)
            .gte('scheduled_at', new Date(+scheduled - 480 * 60000).toISOString())
            .lt('scheduled_at', new Date(+scheduled + duration * 60000).toISOString());
        if (!current()) return;
        if (nearby.error) {
            setNotice(dentayaError(nearby.error));
            return;
        }
        const alreadyCreated = !editing && nearby.data?.some(row => row.client_request_id === requestId);
        if (!alreadyCreated) {
            if ((!editing || isActiveAppointment(editing.status)) &&
                conflicts(nearby.data ?? [], { id: editing?.id ?? '', patient_id: form.patientId, scheduled_at: scheduled.toISOString(), duration_minutes: duration, status: 'scheduled' }).length) {
                setNotice(calendarCopy.conflict);
                return;
            }
            const payload = { appointment_type: form.type.trim() || 'Kontrol', scheduled_at: scheduled.toISOString(), duration_minutes: duration, notes: form.notes.trim() || null };
            const result = editing
                ? await supabase.from('appointments').update({ ...payload, updated_at: new Date().toISOString() })
                    .eq('id', editing.id).eq('organization_id', org.id).eq('updated_at', editing.updated_at).select('id')
                : await supabase.from('appointments').insert({ ...payload, organization_id: org.id, patient_id: form.patientId, status: 'scheduled', client_request_id: requestId });
            if (!current()) return;
            if (editing && !result.error && !result.data?.length) {
                setNotice('Kayıt başka bir oturumda değiştirildi. Takvimi yenileyin.');
                return;
            }
            let error = result.error;
            if (!editing && error?.code === "23505") {
                const existing = await supabase.from("appointments").select("id")
                    .eq("organization_id", org.id).eq("client_request_id", requestId).maybeSingle();
                if (!current()) return;
                if (existing.data) error = null;
            }
            if (error) {
                setNotice(error.code === '23P01' ? calendarCopy.conflict : dentayaError(error));
                return;
            }
        }
        appointmentRequestId.current = null;
        formOpen.current=false;formVersion.current++;
        setShowCreate(false);
        setForm({ ...EMPTY, patientId: patients[0]?.id ?? "" });
        setSelectedDay(form.date);
        await load(org, form.date);
        if(pageLive.current&&activeScope.current===submittedScope)setNotice(editing ? "Randevu güncellendi." : "Randevu oluşturuldu.");
        } catch (error) {
            if(current())setNotice(dentayaError(error));
        } finally {
            if(pageLive.current)setBusy(false);
            createLock.current = false;
        }
    }
    useEffect(() => {
        if (!showCreate)
            return;
        const previous = document.activeElement as HTMLElement | null;
        const el = modalRef.current;
        const focusable = () => Array.from(el?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]') ?? []);
        (focusable()[0]??el)?.focus();
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeFormRef.current();
            }
            if (e.key === 'Tab') {
                const nodes = focusable(), first = nodes[0], last = nodes[nodes.length - 1];
                if(!nodes.length){e.preventDefault();el?.focus();}
                else if (e.shiftKey && (document.activeElement === first||document.activeElement===el||!el?.contains(document.activeElement))) {
                    e.preventDefault();
                    last?.focus();
                }
                else if (!e.shiftKey && (document.activeElement === last||!el?.contains(document.activeElement))) {
                    e.preventDefault();
                    first?.focus();
                }
            }
        };
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('keydown', key); if(previous?.isConnected)previous.focus(); };
    }, [showCreate]);
    // Disabling the focused field blurs it to the page body. Keep the pending
    // commit inside its dialog without rerunning the open/close focus lifecycle.
    useEffect(() => {
        if(showCreate&&busy)modalRef.current?.focus();
    }, [showCreate,busy]);
    async function setStatus(id: string, status: string) {
        if (!canEdit || !org || createLock.current)
            return;
        if (status === 'cancelled' && !window.confirm(uiText('Randevuyu iptal etmek istiyor musunuz?')))
            return;
        createLock.current = true;
        setBusy(true);
        const appointment = appointments.find(row => row.id === id);
        try {
            if (!appointment || !isActiveAppointment(appointment.status)) {
                setNotice(copy("Randevu artık aktif değil. Takvimi yenileyin."));
                return;
            }
            const { data, error } = await supabase.from("appointments")
                .update({ status, updated_at: new Date().toISOString() })
                .eq("id", id).eq("organization_id", org.id).eq("updated_at", appointment.updated_at).select("id");
            if (error) {
                setNotice(dentayaError(error));
                return;
            }
            if (!data?.length) {
                setNotice(copy("Randevu başka bir oturumda değiştirildi veya işlem yetkiniz yok. Takvimi yenileyin."));
                return;
            }
            await load(org, selectedDay);
        } catch (error) {
            setNotice(dentayaError(error));
        } finally {
            setBusy(false);
            createLock.current = false;
        }
    }
    if (loading) return <LoadingExperience title="Randevular yükleniyor…"/>;
    if (org?.org_type !== "clinic")
        return <UiNode as="main" className="appointment-page"><UiNode as="section" className="apt-access"><UiNode as="h1">Randevular klinik modülüdür.</UiNode><Link href={org?.org_type === "laboratory" ? "/lab" : "/"} className="apt-control">Çalışma alanına dön</Link></UiNode></UiNode>;
    if (!canEdit) return <UiNode as="main" className="appointment-page"><UiNode as="section" className="apt-access" role="alert">{uiText("Bu işlem için yetkin yok.")}<Link href="/clinic" className="apt-control">Çalışma alanına dön</Link></UiNode></UiNode>;
    return <UiNode as="main" className="appointment-page">
      <ConnectionStatus />
      <UiNode as="header" className="apt-head">
        <UiNode as="div" className="apt-title">
          <DentayaIcon name="calendar" size={18}/>
          <UiNode as="h1">{uiText("Randevular")}</UiNode>
          <Link href="/clinic" className="apt-back"><UserText>{org.name}</UserText></Link>
        </UiNode>
        <UiNode as="div" className="apt-head-actions">
          <Link href="/patients" className="apt-control">{uiText("Hastalar")}</Link>
          <UiNode as="button" type="button" disabled={busy} onClick={openCreate} className="apt-control apt-primary">+ Randevu Ekle</UiNode>
        </UiNode>
      </UiNode>
      {notice && !showCreate && <UiNode as="p" role="status" className="apt-notice">{notice}</UiNode>}
      <UiNode as="div" className="apt-calendar">
        <UiNode as="div" className="planner-toolbar apt-period">
          <UiNode as="button" type="button" aria-label="Önceki hafta" onClick={() => selectDay(shiftDate(selectedDay, -7))}>«</UiNode>
          <UiNode as="button" type="button" aria-label={calendarCopy.previousDay} onClick={() => selectDay(shiftDate(selectedDay, -1))}>←</UiNode>
          <UiNode as="button" type="button" onClick={() => selectDay(dateKey())}>{uiText("Bugün")}</UiNode>
          <UiNode as="label">{uiText("Randevu günü")}
            <UiNode as="input" type="date" value={selectedDay} onChange={e => { if (appointmentDateTime(e.target.value, '12:00')) selectDay(e.target.value); }}/>
          </UiNode>
          <UiNode as="button" type="button" aria-label={calendarCopy.nextDay} onClick={() => selectDay(shiftDate(selectedDay, 1))}>→</UiNode>
          <UiNode as="button" type="button" aria-label="Sonraki hafta" onClick={() => selectDay(shiftDate(selectedDay, 7))}>»</UiNode>
        </UiNode>
        <UiNode as="div" className="planner-week" aria-label={calendarCopy.days}>
          {days.map(day => <UiNode as="button" type="button" key={day} aria-pressed={selectedDay === day} aria-current={day === actualToday ? "date" : undefined} onClick={() => selectDay(day)}>
            <UiNode as="span">{new Date(`${day}T12:00:00`).toLocaleDateString(intlLocale(), { weekday: 'short' })}</UiNode>
            <UiNode as="strong">{day.slice(-2)}</UiNode>
            <UiNode as="small">{visibleCalendar ? appointments.filter(a => dateKey(new Date(a.scheduled_at)) === day && isActiveAppointment(a.status)).length : "—"} {uiText("aktif")}</UiNode>
          </UiNode>)}
        </UiNode>
        <UiNode as="details" className="planner-openings">
          <UiNode as="summary">Seçilen günün 30 dakikalık boş aralıkları</UiNode>
          <UiNode as="p">09.00–18.00 · {calendarCopy.workingPeriod} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</UiNode>
          {!openingsAvailable
            ? <UiNode as="p">{calendarCopy.incomplete}</UiNode>
            : openings.length === 0
              ? <UiNode as="p">{calendarCopy.noOpening}</UiNode>
              : <UiNode as="div" className="apt-openings">{openings.map(time => <UiNode as="button" type="button" key={time} disabled={busy} onClick={() => openForm(null, time)}>{time}</UiNode>)}</UiNode>}
        </UiNode>
      </UiNode>
      <UiNode as="section" className="apt-results" aria-label={calendarCopy.results}>
        <UiNode as="footer" className="apt-summary">
          <UiNode as="span">{uiText("Seçilen gün")} <UiNode as="strong">{visibleCalendar ? todayCount : '—'}</UiNode></UiNode>
          <UiNode as="span">{calendarCopy.upcoming} <UiNode as="strong">{visibleCalendar ? upcoming : '—'}</UiNode></UiNode>
          <UiNode as="span">{uiText("Hastalar")} <UiNode as="strong">{patientCount ?? "—"}</UiNode></UiNode>
          <UiNode as="span">{calendarCopy.completed} <UiNode as="strong">{visibleCalendar ? completed : '—'}</UiNode></UiNode>
        </UiNode>
        <UiNode as="div" className="apt-filters">
          <UiNode as="div" className="apt-range" role="group" aria-label={calendarCopy.range}>
            {(["today", "all", "upcoming"] as const).map(value => <UiNode as="button" type="button" key={value} className="apt-control" aria-pressed={view === value} onClick={() => setView(value)}>
              {value === "today" ? "Seçilen gün" : value === "all" ? "Bu hafta" : "Yaklaşan"}
            </UiNode>)}
          </UiNode>
          <UiNode as="input" type="search" aria-label="Hasta veya işlem ara" placeholder={calendarCopy.search} value={query} onChange={e => setQuery(e.target.value)}/>
          <UiNode as="select" aria-label={calendarCopy.filterStatus} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <UiNode as="option" value="">Tüm durumlar</UiNode>
            {Object.entries(APPOINTMENT_STATUSES).map(([value, label]) => <UiNode as="option" key={value} value={value}>{label}</UiNode>)}
          </UiNode>
          <UiNode as="select" aria-label={calendarCopy.filterType} value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <UiNode as="option" value="">{calendarCopy.allTypes}</UiNode>
            {typeOptions.map(type => <UiNode as="option" key={type} value={type}><UserText>{type}</UserText></UiNode>)}
          </UiNode>
          {hasFilters && <UiNode as="button" type="button" className="apt-control" onClick={clearFilters}>Filtreleri temizle</UiNode>}
          <UiNode as="span" className="apt-count" aria-live="polite">{visibleCalendar && <UiMessage source={calendarCopy.appointmentCount} values={[visible.length]}/>}</UiNode>
        </UiNode>
        {visible.length > 0 ? <UiNode as="table" className="apt-table" aria-label="Randevular">
          <UiNode as="thead"><UiNode as="tr">
            <UiNode as="th" scope="col">Saat</UiNode>
            <UiNode as="th" scope="col">Hasta</UiNode>
            <UiNode as="th" scope="col">Randevu</UiNode>
            <UiNode as="th" scope="col">Durum</UiNode>
            <UiNode as="th" scope="col">{calendarCopy.actions}</UiNode>
          </UiNode></UiNode>
          <UiNode as="tbody">{visible.map(appointment => {
            const patient = patientMap.get(appointment.patient_id);
            const active = isActiveAppointment(appointment.status);
            const localeTag = intlLocale();
            const end = new Date(Date.parse(appointment.scheduled_at) + appointment.duration_minutes * 60000);
            return <UiNode as="tr" key={appointment.id} className="apt-row">
              <UiNode as="td" className="apt-time" data-label={uiText("Saat")}>
                <UiNode as="strong"><UiNode as="time" translateChildren={false} dateTime={appointment.scheduled_at}>{timeOnly(appointment.scheduled_at, localeTag)}</UiNode>–<UiNode as="time" translateChildren={false} dateTime={end.toISOString()}>{timeOnly(end, localeTag)}</UiNode></UiNode>
                {view !== 'today' && <UiNode as="small">{dateOnly(appointment.scheduled_at, localeTag)}</UiNode>}
              </UiNode>
              <UiNode as="td" data-label={uiText("Hasta")}>
                <UiNode as="strong">{patient ? <UiMessage source="{0} {1}" values={[patient.first_name, patient.last_name]} userValues={[0, 1]}/> : uiText("Hasta")}</UiNode>
                {patient?.external_ref && <UiNode as="small"><UserText>{patient.external_ref}</UserText></UiNode>}
              </UiNode>
              <UiNode as="td" data-label={uiText("Randevu")}>
                <UiNode as="strong"><UserText>{appointment.appointment_type}</UserText></UiNode>
                <UiNode as="small"><UiMessage source={calendarCopy.duration} values={[appointment.duration_minutes]}/></UiNode>
                {appointment.notes && <UiNode as="small" className="apt-note" title={appointment.notes}><UserText>{appointment.notes}</UserText></UiNode>}
              </UiNode>
              <UiNode as="td" data-label={uiText("Durum")}><UiNode as="span" className="apt-status" data-status={appointment.status}>{statusLabel(appointment.status)}</UiNode></UiNode>
              <UiNode as="td" className="apt-row-actions" data-label={calendarCopy.actions}>
                <UiNode as="details">
                  <UiNode as="summary">{calendarCopy.actions}</UiNode>
                  <UiNode as="div" className="apt-action-list">
                    <UiNode as="button" disabled={busy} type="button" onClick={() => edit(appointment)} className="apt-control">Düzenle</UiNode>
                    <UiNode as="button" type="button" onClick={() => downloadCalendar(appointment)} className="apt-control">Takvime indir</UiNode>
                    <Link href={`/scans?patient=${appointment.patient_id}`} className="apt-control">Hasta Taramaları</Link>
                    {appointment.status === 'scheduled' && <UiNode as="button" disabled={busy} type="button" onClick={() => void setStatus(appointment.id, 'confirmed')} className="apt-control">{uiText("Onaylandı")}</UiNode>}
                    {active && <>
                      <UiNode as="button" disabled={busy} type="button" onClick={() => void setStatus(appointment.id, 'completed')} className="apt-control">{uiText("Tamamlandı")}</UiNode>
                      <UiNode as="button" disabled={busy} type="button" onClick={() => void setStatus(appointment.id, 'no_show')} className="apt-control">Gelmedi</UiNode>
                      <UiNode as="button" disabled={busy} type="button" onClick={() => void setStatus(appointment.id, 'cancelled')} className="apt-control">{uiText("İptal")}</UiNode>
                    </>}
                  </UiNode>
                </UiNode>
              </UiNode>
            </UiNode>;
          })}</UiNode>
        </UiNode> : <UiNode as="p" className="apt-empty">
          {failedWeek === weekStart && !visibleCalendar ? calendarCopy.error : !visibleCalendar ? calendarCopy.loading : hasFilters ? calendarCopy.noResults : calendarCopy.empty}
        </UiNode>}
      </UiNode>

    {showCreate && <UiNode as="div" className="apt-overlay" onMouseDown={closeForm}><UiNode as="section" ref={modalRef} role="dialog" aria-modal="true" aria-label="Randevu formu" tabIndex={-1} className="apt-modal" onMouseDown={e => e.stopPropagation()}><UiNode as="div" className="apt-modal-head"><UiNode as="h2">{editing ? calendarCopy.edit : "Yeni randevu"}</UiNode><UiNode as="button" type="button" disabled={busy} onClick={closeForm} className="apt-close" title="Kapat">×</UiNode></UiNode><UiNode as="fieldset" disabled={busy} className="apt-form-fields">
      <Field label={uiText("Hasta")}><UiNode as="select" aria-label={uiText("Hasta")} disabled={Boolean(editing)} value={form.patientId} onChange={e => setForm(x => ({ ...x, patientId: e.target.value }))} ><UiNode as="option" value="" disabled>{uiText("Hasta seç")}</UiNode>{patients.map(p => <UiNode as="option" key={p.id} value={p.id}><UserText>{p.first_name}</UserText> <UserText>{p.last_name}</UserText> · {p.external_ref}</UiNode>)}</UiNode></Field>
      <Field label="Randevu tipi"><UiNode as="input" list="appointment-types" maxLength={120} value={form.type} onChange={e => setForm(x => ({ ...x, type: e.target.value }))} /></Field>
      <UiNode as="datalist" id="appointment-types">{["Kontrol", "Dijital tarama", "Preparasyon", "Kapşon provası", "Altyapı provası", "İmplant üstü prova", "Total protez prova", "Teslim"].map(t => <UiNode as="option" key={t} value={t}/>)}</UiNode><Field label={uiText("Tarih")}><UiNode as="input" type="date" value={form.date} onChange={e => setForm(x => ({ ...x, date: e.target.value }))} /></Field>
      <Field label={uiText("Saat")}><UiNode as="input" type="time" value={form.time} onChange={e => setForm(x => ({ ...x, time: e.target.value }))} /></Field>
      <Field label="Süre (dk)"><UiNode as="input" type="number" min={5} max={480} step={5} value={form.duration} onChange={e => setForm(x => ({ ...x, duration: e.target.value }))} /></Field>
      <Field label="Not" wide><UiNode as="textarea" value={form.notes} onChange={e => setForm(x => ({ ...x, notes: e.target.value }))} rows={3} maxLength={2000}/></Field>
    </UiNode>{notice && <UiNode as="p" className="apt-notice" role="alert">{notice}</UiNode>}<UiNode as="div" className="apt-modal-actions"><UiNode as="button" type="button" disabled={busy} onClick={closeForm} className="apt-control">Vazgeç</UiNode><UiNode as="button" type="button" disabled={busy} onClick={() => void create()} className="apt-control apt-primary">{busy ? uiText("Kaydediliyor…") : "Randevuyu Kaydet"}</UiNode></UiNode></UiNode></UiNode>}
  </UiNode>;
}
function Field({ label, children, wide = false }: {
    label: string;
    children: React.ReactNode;
    wide?: boolean;
}) {
    const { t: uiText } = useTranslation();
    return <UiNode as="label" className={wide ? "apt-field apt-field-wide" : "apt-field"}><UiNode as="span">{uiText(label)}</UiNode>{children}</UiNode>;
}
function dateOnly(value: string, localeTag: string) {
    return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short" }).format(new Date(value));
}
function timeOnly(value: string | Date, localeTag: string) {
    return new Intl.DateTimeFormat(localeTag, { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
function statusLabel(value: string) {
    return APPOINTMENT_STATUSES[value as keyof typeof APPOINTMENT_STATUSES] ?? value;
}

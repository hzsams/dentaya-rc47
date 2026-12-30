"use client";
import { tableRowNavigation } from '@/lib/table-row-navigation';
import { useRecordDialog } from "@/lib/use-record-dialog";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { canAccessWorkspaceRoute, canManageClinicRecords } from "../../../electron/workspace-policy.cjs";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { getLocale, useTranslation } from '@/lib/i18n';
import { workflowText } from '@/lib/i18n/workflow-safety';
import ToothChart from "@/app/ToothChart";
import FdiArchPreview from "@/app/FdiArchPreview";
import { EMPTY_TOOTH_PLAN, writeToothPlan, type ToothPlan } from "@/lib/tooth-plan";
import { useEffect, useMemo, useRef, useState, type CSSProperties, } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import type { RealtimeChannel, User } from "@supabase/supabase-js";
import { getActiveMembership } from "@/lib/workspace-membership";
import DentayaIcon from "@/app/DentayaIcon";
import ConnectionStatus from "@/app/ConnectionStatus";
import { dentayaError, isNonFutureDate, isReasonablePhone, isValidEmail, isFutureDate } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { requestIdentity, type RequestIdentity } from "@/lib/workflow-safety";
import { dy, useDentayaThemeRuntime } from "@/app/dentaya-theme";
import "./patients.css";
type Organization = {
    role: string;
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
    demo_mode: boolean;
};
type Patient = {
    id: string;
    external_ref: string | null;
    first_name: string;
    last_name: string;
    date_of_birth: string | null;
    sex: string | null;
    phone: string | null;
    email: string | null;
    blood_group: string | null;
    allergy_notes: string | null;
    medical_notes: string | null;
    dental_notes: string | null;
    consent_status: string;
    demo_mode: boolean;
    created_at: string;
};
type Lab = {
    id: string;
    name: string;
};
type ScanMeta = {
    patient_id: string;
    captured_at: string;
};
type PatientForm = {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    dateOfBirth: string;
    sex: string;
    bloodGroup: string;
    allergyNotes: string;
    medicalNotes: string;
    dentalNotes: string;
};
const EMPTY_PATIENT: PatientForm = {
    firstName: "", lastName: "", phone: "", email: "", dateOfBirth: "", sex: "", bloodGroup: "",
    allergyNotes: "", medicalNotes: "", dentalNotes: "",
};
type CaseForm = {
    labOrgId: string;
    caseType: string;
    toothCodes: string;
    toothPlan: ToothPlan;
    material: string;
    shade: string;
    dueDate: string;
    priority: "low" | "normal" | "high" | "urgent";
    clinicalNotes: string;
};
const EMPTY_CASE: CaseForm = {
    labOrgId: "", caseType: "Crown", toothCodes: "", toothPlan: EMPTY_TOOTH_PLAN, material: "Zirconia", shade: "A2",
    dueDate: "", priority: "normal", clinicalNotes: "",
};
export default function PatientsPage() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [user, setUser] = useState<User | null>(null);
    const [org, setOrg] = useState<Organization | null>(null);
    const { workspace, userId } = useWorkspaceSession();
    const canEdit = Boolean(org && workspace?.id === org.id && canManageClinicRecords(workspace)
        && canManageClinicRecords({type: org.org_type, role: org.role}));
    const [patients, setPatients] = useState<Patient[]>([]);
    const [labs, setLabs] = useState<Lab[]>([]);
    const [scans, setScans] = useState<ScanMeta[]>([]);
    const [search, setSearch] = useState("");
    const [scanOnly, setScanOnly] = useState(false);
    const [nameSort, setNameSort] = useState<"ascending" | "descending" | "none">("none");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [notice, setNotice] = useState("");
    const [showCreate, setShowCreate] = useState(false);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [form, setForm] = useState<PatientForm>(EMPTY_PATIENT);
    const [savingPatient, setSavingPatient] = useState(false);
    const [casePatient, setCasePatient] = useState<Patient | null>(null);
    const [caseForm, setCaseForm] = useState<CaseForm>(EMPTY_CASE);
    const [savingCase, setSavingCase] = useState(false);
    const patientSubmitLock = useRef(false);
    const patientRequestId = useRef<RequestIdentity | null>(null);
    const caseSubmitLock = useRef(false);
    const caseRequestId = useRef<RequestIdentity | null>(null);
    const activeScope = useRef("");
    const patientLoadVersion = useRef<symbol | null>(null);
    const patientDirty = showCreate && JSON.stringify(form) !== JSON.stringify(EMPTY_PATIENT);
    const [caseInitial, setCaseInitial] = useState<CaseForm>(EMPTY_CASE);
    const caseDirty = Boolean(casePatient) && JSON.stringify(caseForm) !== JSON.stringify(caseInitial);
    useUnsavedChanges(patientDirty || caseDirty || savingCase || savingPatient, locale);
    function closePatient() {
        if (patientSubmitLock.current) return;
        setNotice("");
        setShowCreate(false);
    }
    function closeCase() {
        if (caseSubmitLock.current || (caseDirty && !window.confirm(workflowText(locale, "Kaydedilmemiş değişiklikler var. Bu ekrandan ayrılmak istiyor musunuz?")))) return;
        setNotice("");
        setCasePatient(null);
    }
    const patientDialog = useRecordDialog(showCreate && canEdit, savingPatient, closePatient);
    const caseDialog = useRecordDialog(Boolean(casePatient) && canEdit, savingCase, closeCase);
    useEffect(() => {
        let active = true;
        let channel: RealtimeChannel | null = null;
        async function init() {
            const { data: auth } = await supabase.auth.getSession();
            if (!active) return;
            const currentUser = auth.session?.user;
            if (!currentUser) {
                router.replace("/workspace");
                return;
            }
            setUser(currentUser);
            const { data: membership, error: membershipError } = await getActiveMembership(currentUser.id);
            if (!active) return;
            if (membershipError || !membership) {
                setNotice(dentayaError(membershipError, "Aktif kurum bulunamadı."));
                setLoading(false);
                return;
            }
            const { data: orgData, error: orgError } = await supabase
                .from("organizations").select("id,name,org_type,demo_mode")
                .eq("id", membership.organization_id).maybeSingle();
            if (!active) return;
            if (orgError || !orgData) {
                setNotice(dentayaError(orgError, "Kurum bilgisi alınamadı."));
                setLoading(false);
                return;
            }
            const currentOrg = { ...orgData, role: membership.role } as Organization;
            activeScope.current = currentOrg.id;
            setOrg(currentOrg);
            if (currentOrg.org_type !== "clinic") {
                setLoading(false);
                return;
            }
            await Promise.all([loadPatients(currentOrg), canManageClinicRecords({type:currentOrg.org_type, role:currentOrg.role}) && loadLabs()]);
            if (!active)
                return;
            channel = supabase.channel(`patients-mvp-${currentOrg.id}`)
                .on("postgres_changes", { event: "*", schema: "public", table: "patients", filter: `owning_org_id=eq.${currentOrg.id}` }, () => void loadPatients(currentOrg))
                .subscribe();
            setLoading(false);
        }
        void init();
        return () => {
            active = false;
            activeScope.current = "";
            patientLoadVersion.current = null;
            if (channel) void supabase.removeChannel(channel);
        };
    }, [router]);
    useEffect(() => {
        function recover() {
            if (org?.org_type === "clinic") {
                void loadPatients(org);
                if (canEdit) void loadLabs();
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
    }, [org, canEdit]);
    async function loadPatients(org: Organization) {
        const version = Symbol();
        patientLoadVersion.current = version;
        const current = () => activeScope.current === org.id && version === patientLoadVersion.current;
        const { data, error } = await supabase.from("patients")
            .select("id,external_ref,first_name,last_name,date_of_birth,sex,phone,email,blood_group,allergy_notes,medical_notes,dental_notes,consent_status,demo_mode,created_at")
            .eq("owning_org_id", org.id).eq("demo_mode", org.demo_mode === true).order("created_at", { ascending: false }).limit(300);
        if (!current()) return;
        if (error) {
            setNotice(dentayaError(error));
            return;
        }
        const rows = (data ?? []) as Patient[];
        setPatients(rows);
        if (!rows.length) {
            setScans([]);
            return;
        }
        const { data: scanRows } = await supabase.from("scan_sessions").select("patient_id,captured_at")
            .in("patient_id", rows.map(x => x.id)).order("captured_at", { ascending: false }).limit(600);
        if (current()) setScans((scanRows ?? []) as ScanMeta[]);
    }
    async function loadLabs() {
        const { data, error } = await supabase.from("organizations").select("id,name")
            .eq("org_type", "laboratory").eq("directory_visible", true).order("name").limit(120);
        if (error) {
            setNotice(dentayaError(error));
            return;
        }
        const rows = (data ?? []) as Lab[];
        setLabs(rows);
        setCaseForm(current => ({ ...current, labOrgId: current.labOrgId || rows[0]?.id || "" }));
    }
    const scanMap = useMemo(() => {
        const map = new Map<string, {
            count: number;
            latest: string | null;
        }>();
        for (const scan of scans) {
            const current = map.get(scan.patient_id) ?? { count: 0, latest: null };
            current.count += 1;
            if (!current.latest || new Date(scan.captured_at) > new Date(current.latest))
                current.latest = scan.captured_at;
            map.set(scan.patient_id, current);
        }
        return map;
    }, [scans]);
    const filtered = useMemo(() => {
        const q = search.trim().toLocaleLowerCase(intlLocale());
        const rows = patients.filter(patient =>
            (!scanOnly || scanMap.has(patient.id)) &&
            (!q || [patient.first_name, patient.last_name, patient.external_ref, patient.phone, patient.email]
                .filter(Boolean).join(" ").toLocaleLowerCase(intlLocale()).includes(q)));
        if (nameSort !== "none") {
            const collator = new Intl.Collator(intlLocale(), {sensitivity: "base", numeric: true});
            rows.sort((a, b) => (nameSort === "ascending" ? 1 : -1) *
                collator.compare([a.first_name, a.last_name].join(" "), [b.first_name, b.last_name].join(" ")));
        }
        return rows;
    }, [patients, search, nameSort, scanOnly, scanMap, intlLocale]);
    const selected = filtered.find(patient => patient.id === selectedId) ?? filtered[0];
    const selectedScan = selected ? scanMap.get(selected.id) : undefined;
    const recentPatients = patients.filter(p => Date.now() - new Date(p.created_at).getTime() < 30 * 86400000).length;
    const withScans = patients.filter(p => (scanMap.get(p.id)?.count ?? 0) > 0).length;
    async function createPatient(next: "stay" | "scan" | "case" = "stay") {
        if (!canEdit || !showCreate || !org || !user || patientSubmitLock.current)
            return;
        if (!form.firstName.trim() || !form.lastName.trim()) {
            setNotice("Hızlı kayıt için yalnızca ad ve soyad zorunlu.");
            return;
        }
        if (form.firstName.trim().length > 80 || form.lastName.trim().length > 80) {
            setNotice("Ad ve soyad alanları 80 karakterden uzun olamaz.");
            return;
        }
        if (!isValidEmail(form.email)) {
            setNotice("E-posta adresi geçerli görünmüyor.");
            return;
        }
        if (!isReasonablePhone(form.phone)) {
            setNotice("Telefon numarasını ülke koduyla birlikte geçerli biçimde yaz.");
            return;
        }
        if (!isNonFutureDate(form.dateOfBirth)) {
            setNotice("Doğum tarihi gelecekte olamaz.");
            return;
        }
        patientSubmitLock.current = true;
        const identity = requestIdentity(patientRequestId.current, { org: org.id, form });
        patientRequestId.current = identity;
        const requestId = identity.id;
        setSavingPatient(true);
        setNotice("");
        const current = () => activeScope.current === org.id;
        try {
            const result = await supabase.from("patients").insert({
                owning_org_id: org.id,
                first_name: form.firstName.trim(),
                last_name: form.lastName.trim(),
                phone: form.phone.trim() || null,
                email: form.email.trim() || null,
                date_of_birth: form.dateOfBirth || null,
                sex: form.sex || null,
                blood_group: form.bloodGroup.trim() || null,
                allergy_notes: form.allergyNotes.trim() || null,
                medical_notes: form.medicalNotes.trim() || null,
                dental_notes: form.dentalNotes.trim() || null,
                consent_status: org.demo_mode ? "demo" : "pending",
                demo_mode: org.demo_mode,
                created_by: user.id,
                client_request_id: requestId,
            }).select("id,external_ref,first_name,last_name,date_of_birth,sex,phone,email,blood_group,allergy_notes,medical_notes,dental_notes,consent_status,demo_mode,created_at").single();
            let data = result.data;
            let error = result.error;
            if (error?.code === "23505") {
                const existing = await supabase.from("patients")
                    .select("id,external_ref,first_name,last_name,date_of_birth,sex,phone,email,blood_group,allergy_notes,medical_notes,dental_notes,consent_status,demo_mode,created_at")
                   .eq("owning_org_id", org.id)
                    .eq("client_request_id", requestId)
                    .maybeSingle();
                data = existing.data;
                error = existing.error;
            }
            if (!current()) return;
            if (error || !data) {
                setNotice(dentayaError(error, "Hasta kaydı oluşturulamadı."));
                return;
            }
            patientRequestId.current = null;
            const created = data as Patient;
            setForm(EMPTY_PATIENT);
            setShowAdvanced(false);
            setShowCreate(false);
            await loadPatients(org);
            if (!current()) return;
            if (next === "scan") {
                router.push(`/scan-studio?patient=${created.id}`);
                return;
            }
            if (next === "case") {
                openCase(created);
                return;
            }
            setSearch("");
            setScanOnly(false);
            setSelectedId(created.id);
            setNotice(`${created.first_name} ${created.last_name} kaydedildi.`);
        } catch (error) {
            if (current()) setNotice(dentayaError(error));
        } finally {
            patientSubmitLock.current = false;
            if (current()) setSavingPatient(false);
        }
    }
    function openCase(patient: Patient) {
        if (!canEdit || caseSubmitLock.current) return;
        const initial = { ...EMPTY_CASE, labOrgId: labs[0]?.id ?? "" };
        setCasePatient(patient);
        setCaseInitial(initial);
        setCaseForm(initial);
        setNotice("");
    }
    async function createCase() {
        if (!canEdit || !org || !casePatient || caseSubmitLock.current)
            return;
        if (!caseForm.labOrgId) {
            setNotice("Laboratuvar seç.");
            return;
        }
        const teeth = [...new Set(caseForm.toothCodes.split(/[,\s]+/).map(x => x.trim()).filter(Boolean))];
        if (!teeth.length) {
            setNotice("En az bir FDI diş numarası gerekli. Örnek: 16");
            return;
        }
        if (teeth.length > 32 || teeth.some(x => !/^(?:[1-4][1-8]|[5-8][1-5])$/.test(x))) {
            setNotice("FDI diş numaralarını kontrol et. Örnek: 11, 16, 21, 46");
            return;
        }
        if (caseForm.dueDate && !isFutureDate(caseForm.dueDate)) {
            setNotice("Yeni vakanın termin tarihi bugün veya daha ileri bir tarih olmalı.");
            return;
        }
        if (writeToothPlan(caseForm.clinicalNotes, caseForm.toothPlan, teeth).length > 4000) {
            setNotice("Klinik notunu kısaltın; diş planıyla birlikte kayıt sınırı aşılıyor.");
            return;
        }
        caseSubmitLock.current = true;
        const identity = requestIdentity(caseRequestId.current, { patient: casePatient.id, caseForm });
        caseRequestId.current = identity;
        const requestId = identity.id;
        setSavingCase(true);
        setNotice("");
        const current = () => activeScope.current === org.id;
        try {
            const { data, error } = await supabase.rpc("create_case_from_patient", {
                p_patient_id: casePatient.id, p_lab_org_id: caseForm.labOrgId,
                p_title: `${caseForm.caseType} · ${casePatient.first_name} ${casePatient.last_name}`,
                p_case_type: caseForm.caseType, p_tooth_codes: teeth, p_material: caseForm.material.trim() || null,
                p_shade: caseForm.shade.trim() || null, p_due_date: caseForm.dueDate || null,
                p_clinical_notes: writeToothPlan(caseForm.clinicalNotes, caseForm.toothPlan, teeth), p_priority: caseForm.priority,
                p_request_id: requestId,
            });
            if (!current()) return;
            if (error) {
                setNotice(dentayaError(error));
                return;
            }
            if (typeof data !== "string" || !data) {
                setNotice(workflowText(getLocale(), "Vaka kaydı doğrulanamadı. Bilgileriniz korundu; tekrar deneyin."));
                return;
            }
            caseRequestId.current = null;
            setCasePatient(null);
            router.push(`/cases/${data}`);
        } catch (error) {
            if (current()) setNotice(dentayaError(error));
        } finally {
            caseSubmitLock.current = false;
            if (current()) setSavingCase(false);
        }
    }
    if (loading) return <LoadingExperience title="Hasta kayıtları yükleniyor…"/>;
    if (!org || org.org_type !== "clinic")
        return <UiNode as="main" className="patients-workspace"><UiNode as="section" className="patient-access-message"><UiNode as="h1">Hasta kayıtları klinik alanındadır.</UiNode><Link href={org?.org_type === "laboratory" ? "/lab" : "/"} className="patient-command">Çalışma alanına dön</Link></UiNode></UiNode>;
    return <UiNode as="main" className="patients-workspace">
    <ConnectionStatus />
    <UiNode as="header" className="patient-workspace-title">
      <DentayaIcon name="patient" size={18}/>
      <UiNode as="h1">{uiText("Hastalar")}</UiNode>
      <Link href="/clinic" className="patient-clinic-link"><UserText>{org.name}</UserText></Link>
    </UiNode>
    <UiNode as="div" className="patient-workspace-tools">
      {canEdit && <UiNode as="button" type="button" disabled={savingPatient} onClick={() => { setNotice(""); setShowCreate(true); }} className="patient-command patient-command-primary">{uiText("+ Yeni Hasta")}</UiNode>}
      <UiNode as="label" className="patient-search">
        <DentayaIcon name="search" size={16}/>
        <UiNode as="input" type="search" aria-label="Hasta adı veya referans ara" value={search} onChange={e => setSearch(e.target.value)} placeholder="Ad, referans, telefon veya e-posta ara…"/>
      </UiNode>
      <UiNode as="button" type="button" className="patient-command" aria-pressed={scanOnly} onClick={() => setScanOnly(value => !value)}>
        <DentayaIcon name="scan" size={15}/>{uiText("En az bir taraması olan hasta")}
      </UiNode>
    </UiNode>
    {notice && !showCreate && !casePatient && <UiNode as="p" role="status" className="patient-notice">{notice}</UiNode>}

    <UiNode as="div" className="patient-records">
      <UiNode as="section" className="patient-register" aria-label="Hasta Yönetimi">
        <UiNode as="div" className="patient-table-overflow">
          <UiNode as="table" className="patient-table">
            <UiNode as="thead"><UiNode as="tr">
              <UiNode as="th" scope="col" aria-sort={nameSort}>
                <UiNode as="button" type="button" onClick={() => setNameSort(value => value === "none" ? "ascending" : value === "ascending" ? "descending" : "none")}>
                  {uiText("Hasta")} <UiNode as="span" aria-hidden="true">{nameSort === "none" ? "↕" : nameSort === "ascending" ? "↑" : "↓"}</UiNode>
                </UiNode>
              </UiNode>
              <UiNode as="th" scope="col">Kod</UiNode>
              <UiNode as="th" scope="col">Telefon</UiNode>
              <UiNode as="th" scope="col">Tarama</UiNode>
            </UiNode></UiNode>
            <UiNode as="tbody">{filtered.map((patient, index) => (
              <UiNode as="tr" key={patient.id} className="patient-card patient-row" data-selected={selected?.id === patient.id} onClick={() => setSelectedId(patient.id)}>
                <UiNode as="td"><UiNode as="button" type="button" aria-controls="patient-record-pane" aria-pressed={selected?.id === patient.id}
                    {...tableRowNavigation(filtered, index, selected?.id, setSelectedId)}>
                  <UserText>{patient.first_name}</UserText> <UserText>{patient.last_name}</UserText>
                </UiNode></UiNode>
                <UiNode as="td"><UserText>{patient.external_ref ?? "—"}</UserText></UiNode>
                <UiNode as="td"><UserText>{patient.phone ?? "—"}</UserText></UiNode>
                <UiNode as="td">{scanMap.get(patient.id)?.count ?? 0}</UiNode>
              </UiNode>
            ))}</UiNode>
          </UiNode>
        </UiNode>
        {!filtered.length && <UiNode as="p" className="patient-empty" role="status">
          {patients.length ? uiText("Aramana uyan hasta yok") : uiText("Hasta kaydı bulunamadı.")}
          {(search || scanOnly) && <UiNode as="button" type="button" className="patient-command" onClick={() => {setSearch("");setScanOnly(false);}}>Aramayı Temizle</UiNode>}
        </UiNode>}
      </UiNode>

      <UiNode as="aside" className="patient-record-pane" id="patient-record-pane" aria-labelledby="patient-record-title">
        <UiNode as="h2" id="patient-record-title">Hasta Kaydı</UiNode>
        {selected && <UiNode as="div" className="patient-record-body">
          <UiNode as="h3"><UserText>{selected.first_name}</UserText> <UserText>{selected.last_name}</UserText></UiNode>
          {selected.demo_mode && <UiNode as="small">Demo</UiNode>}
          <UiNode as="dl">
            <PatientDetail label="Kod" value={selected.external_ref}/>
            <PatientDetail label="Telefon" value={selected.phone}/>
            <PatientDetail label="E-posta" value={selected.email}/>
            <PatientDetail label="Doğum tarihi" value={selected.date_of_birth ? shortDate(selected.date_of_birth, intlLocale()) : null}/>
            <PatientDetail label="Son tarama" value={selectedScan?.latest ? shortDate(selectedScan.latest, intlLocale()) : null}/>
            {selected.dental_notes && <PatientDetail label="Dental not" value={selected.dental_notes}/>}
          </UiNode>
          <UiNode as="div" className="patient-record-actions">
            <Link href={selected.demo_mode && selected.external_ref?.startsWith("DENTAYA-TRAINING-") ? `/training?case=${encodeURIComponent(selected.external_ref.replace("DENTAYA-TRAINING-", ""))}` : `/scans?patient=${selected.id}`} className="patient-command"><DentayaIcon name="scan" size={15}/>{selected.demo_mode && selected.external_ref?.startsWith("DENTAYA-TRAINING-") ? "Demo tarama / senaryo" : "Dental Twin / 3D"}</Link>
            {canEdit && <><Link href={`/scan-studio?patient=${selected.id}`} className="patient-command">Yeni Tarama</Link>
            <UiNode as="button" type="button" onClick={() => openCase(selected)} className="patient-command"><DentayaIcon name="case" size={15}/>Vaka Aç</UiNode></>}
          </UiNode>
          {user && userId === user.id && workspace?.userId === user.id && workspace.id === org.id &&
            workspace.type === "clinic" && canAccessWorkspaceRoute(workspace, "/cases") &&
            selected.demo_mode === org.demo_mode &&
            <PatientCaseTeeth key={`${user.id}:${org.id}:${org.demo_mode}:${selected.id}`}
              clinicId={org.id} patientId={selected.id} demo={org.demo_mode}/>}
        </UiNode>}
      </UiNode>
    </UiNode>
    <UiNode as="footer" className="patient-record-status">
      <UiNode as="span">Toplam Hasta <UiNode as="strong">{patients.length}</UiNode></UiNode>
      <UiNode as="span">Son 30 Gün <UiNode as="strong">{recentPatients}</UiNode></UiNode>
      <UiNode as="span">En az bir taraması olan hasta <UiNode as="strong">{withScans}</UiNode></UiNode>
      {filtered.length !== patients.length && <UiNode as="span" role="status"><UiNode as="strong">{filtered.length}</UiNode> hasta gösteriliyor</UiNode>}
    </UiNode>

    {canEdit && showCreate && <UiNode as="div" style={ui.overlay} onMouseDown={closePatient}>
      <UiNode as="section" ref={patientDialog} tabIndex={-1} aria-busy={savingPatient} className="patient-dialog" style={ui.modal} role="dialog" aria-modal="true" aria-labelledby="patient-dialog-title" onMouseDown={e => e.stopPropagation()}>
        <UiNode as="div" style={ui.modalHead}>
          <UiNode as="h2" id="patient-dialog-title" style={ui.modalTitle}>{uiText("Yeni Hasta")}</UiNode>
          <UiNode as="button" type="button" aria-label="Kapat" disabled={savingPatient} onClick={closePatient} style={ui.close}>×</UiNode>
        </UiNode>
        <UiNode as="fieldset" disabled={savingPatient} className="patient-fields">
        <UiNode as="div" className="patient-form-grid" style={ui.formGrid}>
          <Field label="Ad *"><UiNode as="input" value={form.firstName} onChange={e => setForm(x => ({ ...x, firstName: e.target.value }))} style={ui.input}/></Field>
          <Field label="Soyad *"><UiNode as="input" value={form.lastName} onChange={e => setForm(x => ({ ...x, lastName: e.target.value }))} style={ui.input}/></Field>
          <Field label={uiText("Telefon")}><UiNode as="input" value={form.phone} onChange={e => setForm(x => ({ ...x, phone: e.target.value }))} placeholder="05xx…" style={ui.input}/></Field>
          <Field label={uiText("E-posta")}><UiNode as="input" value={form.email} onChange={e => setForm(x => ({ ...x, email: e.target.value }))} type="email" style={ui.input}/></Field>
        </UiNode>

        <UiNode as="button" type="button" onClick={() => setShowAdvanced(v => !v)} style={ui.advancedButton}>{showAdvanced ? "Ek bilgileri gizle" : "Ek bilgileri göster"} ↓</UiNode>

        {showAdvanced && <UiNode as="div" className="patient-form-grid" style={ui.formGrid}>
          <Field label="Doğum tarihi"><UiNode as="input" type="date" value={form.dateOfBirth} onChange={e => setForm(x => ({ ...x, dateOfBirth: e.target.value }))} style={ui.input}/></Field>
          <Field label="Cinsiyet"><UiNode as="select" value={form.sex} onChange={e => setForm(x => ({ ...x, sex: e.target.value }))} style={ui.input}><UiNode as="option" value="">Belirtilmedi</UiNode><UiNode as="option" value="female">Kadın</UiNode><UiNode as="option" value="male">Erkek</UiNode><UiNode as="option" value="other">Diğer</UiNode></UiNode></Field>
          <Field label="Kan grubu"><UiNode as="input" value={form.bloodGroup} onChange={e => setForm(x => ({ ...x, bloodGroup: e.target.value }))} placeholder="A+" style={ui.input}/></Field>
          <Field label="Alerji notu"><UiNode as="input" value={form.allergyNotes} onChange={e => setForm(x => ({ ...x, allergyNotes: e.target.value }))} style={ui.input}/></Field>
          <Field label="Medikal not" wide><UiNode as="textarea" value={form.medicalNotes} onChange={e => setForm(x => ({ ...x, medicalNotes: e.target.value }))} style={ui.textarea}/></Field>
          <Field label="Dental not" wide><UiNode as="textarea" value={form.dentalNotes} onChange={e => setForm(x => ({ ...x, dentalNotes: e.target.value }))} style={ui.textarea}/></Field>
        </UiNode>}

        </UiNode>
        {notice && <UiNode as="p" role="alert" className="patient-notice">{notice}</UiNode>}
        <UiNode as="div" className="modal-actions" style={ui.modalActions}>
          <UiNode as="button" type="button" disabled={savingPatient} onClick={() => void createPatient("stay")} style={ui.secondaryButton}>{savingPatient ? uiText("Kaydediliyor…") : uiText("Kaydet")}</UiNode>
          <UiNode as="button" type="button" disabled={savingPatient} onClick={() => void createPatient("scan")} style={ui.secondaryButton}>Kaydet + Tarama Aç</UiNode>
          <UiNode as="button" type="button" disabled={savingPatient} onClick={() => void createPatient("case")} style={ui.primaryButton}>Kaydet + Vaka Aç</UiNode>
        </UiNode>
      </UiNode>
    </UiNode>}

    {canEdit && casePatient && <UiNode as="div" style={ui.overlay} onMouseDown={closeCase}>
      <UiNode as="section" ref={caseDialog} tabIndex={-1} aria-busy={savingCase} className="patient-dialog patient-dialog-case" style={ui.modal} role="dialog" aria-modal="true" aria-labelledby="patient-case-title" onMouseDown={e => e.stopPropagation()}>
        <UiNode as="div" style={ui.modalHead}><UiNode as="h2" style={ui.modalTitle} id="patient-case-title">{uiText("Yeni vaka")} · <UserText>{casePatient.first_name}</UserText> <UserText>{casePatient.last_name}</UserText></UiNode><UiNode as="button" type="button" aria-label="Kapat" disabled={savingCase} onClick={closeCase} style={ui.close}>×</UiNode></UiNode>
        <UiNode as="fieldset" disabled={savingCase} className="patient-fields">
        <UiNode as="div" className="patient-form-grid" style={ui.formGrid}>
          <Field label="Laboratuvar *"><UiNode as="select" value={caseForm.labOrgId} onChange={e => setCaseForm(x => ({ ...x, labOrgId: e.target.value }))} style={ui.input}>{labs.map(l => <UiNode as="option" key={l.id} value={l.id}><UserText>{l.name}</UserText></UiNode>)}</UiNode></Field>
          <Field label="İş tipi"><UiNode as="select" value={caseForm.caseType} onChange={e => setCaseForm(x => ({ ...x, caseType: e.target.value }))} style={ui.input}><UiNode as="option" value="Crown">Kron</UiNode><UiNode as="option" value="Bridge">{uiText("Köprü")}</UiNode><UiNode as="option" value="Veneer">Lamine / Veneer</UiNode><UiNode as="option" value="Inlay / Onlay">Inlay / Onlay</UiNode><UiNode as="option" value="Implant Crown">İmplant Üstü Kron</UiNode><UiNode as="option" value="Night Guard">Gece Plağı</UiNode><UiNode as="option" value="Other">Diğer</UiNode></UiNode></Field>
          <ToothChart selected={caseForm.toothCodes.split(/[,\s]+/).filter(Boolean)} plan={caseForm.toothPlan} disabled={savingCase} onChange={(codes, plan) => setCaseForm(x => ({ ...x, toothCodes: codes.join(', '), toothPlan: plan, caseType: plan.links.length ? 'Bridge' : x.caseType }))}/>

          <Field label="Materyal"><UiNode as="input" value={caseForm.material} onChange={e => setCaseForm(x => ({ ...x, material: e.target.value }))} style={ui.input}/></Field>
          <Field label={uiText("Renk")}><UiNode as="input" value={caseForm.shade} onChange={e => setCaseForm(x => ({ ...x, shade: e.target.value }))} style={ui.input}/></Field>
          <Field label="Termin"><UiNode as="input" type="date" value={caseForm.dueDate} onChange={e => setCaseForm(x => ({ ...x, dueDate: e.target.value }))} style={ui.input}/></Field>
          <Field label={uiText("Öncelik")}><UiNode as="select" value={caseForm.priority} onChange={e => setCaseForm(x => ({ ...x, priority: e.target.value as CaseForm["priority"] }))} style={ui.input}><UiNode as="option" value="normal">{uiText("Normal")}</UiNode><UiNode as="option" value="high">Yüksek</UiNode><UiNode as="option" value="urgent">{uiText("Acil")}</UiNode><UiNode as="option" value="low">Düşük</UiNode></UiNode></Field>
          <Field label="Klinik not" wide><UiNode as="textarea" value={caseForm.clinicalNotes} onChange={e => setCaseForm(x => ({ ...x, clinicalNotes: e.target.value }))} style={ui.textarea}/></Field>
        </UiNode>
        </UiNode>
        {notice && <UiNode as="p" role="alert" className="patient-notice">{notice}</UiNode>}
        <UiNode as="div" style={ui.modalActions}><UiNode as="button" type="button" disabled={savingCase} onClick={closeCase} style={ui.secondaryButton}>Vazgeç</UiNode><UiNode as="button" type="button" disabled={savingCase} onClick={() => void createCase()} style={ui.primaryButton}>{savingCase ? "Oluşturuluyor…" : "Vakayı Oluştur"}</UiNode></UiNode>
      </UiNode>
    </UiNode>}
  </UiNode>;
}
type ToothCase = { id: string; case_number: string; tooth_codes: string[] };

// A patient's cases are separate plans. Never combine teeth across visits.
function PatientCaseTeeth({clinicId, patientId, demo}: {clinicId: string; patientId: string; demo: boolean}) {
    const [rows, setRows] = useState<ToothCase[] | null>(null);
    const [choice, setChoice] = useState("");
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            const { data, error } = await supabase.from("cases")
                .select("id,case_number,clinic_org_id,patient_id,demo_mode,tooth_codes")
                .eq("clinic_org_id", clinicId).eq("patient_id", patientId).eq("demo_mode", demo)
                .order("updated_at", { ascending: false }).order("id")
                .abortSignal(controller.signal);
            if (controller.signal.aborted) return;
            if (error) { setFailed(true); return; }
            setRows((data ?? []).filter(row => row.patient_id === patientId &&
                row.clinic_org_id === clinicId && row.demo_mode === demo && Array.isArray(row.tooth_codes)));
        }
        void load();
        return () => controller.abort();
    }, [clinicId, patientId, demo, retry]);
    if (failed) return <UiNode as="div" className="patient-case-teeth" role="status">
        <UiNode as="span">Vaka bilgisi yüklenemedi.</UiNode>
        <UiNode as="button" type="button" className="patient-command"
            onClick={() => { setFailed(false); setRetry(value => value + 1); }}>Tekrar dene</UiNode>
    </UiNode>;
    if (!rows) return <UiNode as="p" role="status" className="patient-case-teeth">Vakalar yükleniyor...</UiNode>;
    const current = rows.find(row => row.id === choice) ?? rows[0];
    if (!current) return null;
    return <UiNode as="section" className="patient-case-teeth">
        <UiNode as="div" className="patient-case-selector">
            <UiNode as="span">Vaka</UiNode>
            {rows.length > 1 ?
                <UiNode as="select" aria-label="Vaka" translateChildren={false} value={current.id}
                    onChange={event => setChoice(event.currentTarget.value)}>
                    {rows.map(row => <UiNode as="option" key={row.id} value={row.id} translateChildren={false}>{row.case_number}</UiNode>)}
                </UiNode> :
                <UiNode as="strong"><UserText>{current.case_number}</UserText></UiNode>}
        </UiNode>
        <UiNode as="div" dir="ltr" translateChildren={false}>
            <UserText>{`FDI · ${current.tooth_codes.join(", ") || "—"}`}</UserText>
        </UiNode>
        {current.tooth_codes.length > 0 && <FdiArchPreview codes={current.tooth_codes}/>}
    </UiNode>;
}

function Field({ label, children, wide = false }: {
    label: string;
    children: React.ReactNode;
    wide?: boolean;
}) {
    const { t: uiText } = useTranslation();
    return <UiNode as="label" style={{ ...ui.field, gridColumn: wide ? "1 / -1" : undefined }}><UiNode as="span">{uiText(label)}</UiNode>{children}</UiNode>;
}
function PatientDetail({ label, value }: { label: string; value: string | null }) {
    return <UiNode as="div">
      <UiNode as="dt">{label}</UiNode>
      <UiNode as="dd"><UserText>{value ?? "—"}</UserText></UiNode>
    </UiNode>;
}
function shortDate(value: string, localeTag: string = "tr-TR") { try {
    return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}
catch {
    return value;
} }
const ui: Record<string, CSSProperties> = {
    overlay: { position: "fixed", inset: 0, zIndex: 100, display: "grid", placeItems: "center", padding: 12, background: "rgba(20,26,32,.42)" },
    modal: { maxHeight: "calc(100dvh - 24px)", overflowY: "auto", padding: 14, border: `1px solid ${dy.border}`, borderRadius: 4, background: "var(--studio-panel, var(--dy-panel-surface))", color: dy.text, boxShadow: `0 10px 28px ${dy.shadow}` },
    modalHead: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, margin: "-14px -14px 12px", padding: "5px 12px", background: "var(--studio-inset, var(--dy-surface2))", borderBottom: `1px solid ${dy.border}` },
    modalTitle: { margin: 0, fontSize: 16, fontWeight: 620 },
    close: { width: 30, height: 28, borderRadius: 3, border: `1px solid ${dy.border}`, background: dy.surface2, color: dy.text, fontSize: 18, cursor: "pointer" },
    formGrid: { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 },
    field: { display: "grid", gap: 4, minWidth: 0, color: dy.muted, fontSize: 12, fontWeight: 550 },
    input: { width: "100%", minWidth: 0, minHeight: 33, padding: "5px 7px", borderRadius: 3, border: `1px solid ${dy.border}`, background: dy.input, color: dy.text, font: "inherit" },
    textarea: { width: "100%", minHeight: 68, padding: 7, borderRadius: 3, border: `1px solid ${dy.border}`, background: dy.input, color: dy.text, resize: "vertical", font: "inherit" },
    advancedButton: { margin: "10px 0", minHeight: 30, padding: "0 8px", borderRadius: 3, border: `1px solid ${dy.border}`, background: dy.surface2, color: dy.text, cursor: "pointer" },
    modalActions: { marginTop: 12, paddingTop: 9, borderTop: `1px solid ${dy.border}`, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 5 },
    primaryButton: { minHeight: 32, padding: "0 9px", border: `1px solid ${dy.accent}`, borderRadius: 3, background: dy.accentSoft, color: dy.text, fontWeight: 620, cursor: "pointer" },
    secondaryButton: { minHeight: 32, padding: "0 9px", border: `1px solid ${dy.border}`, borderRadius: 3, background: dy.surface2, color: dy.text, cursor: "pointer" },
};

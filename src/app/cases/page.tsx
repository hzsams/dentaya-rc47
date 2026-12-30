"use client";
import { formatCaseAmount as money } from "@/lib/case-finance";
import { useRecordDialog } from "@/lib/use-record-dialog";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { canManageClinicRecords } from "../../../electron/workspace-policy.cjs";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";
import FdiArchPreview from '@/app/FdiArchPreview';
import UiNode from "@/lib/i18n/UiNode";
import { getLocale, useTranslation } from '@/lib/i18n';
import { workflowText } from '@/lib/i18n/workflow-safety';
import { tableRowNavigation } from '@/lib/table-row-navigation';
import ToothChart from "@/app/ToothChart";
import { EMPTY_TOOTH_PLAN, writeToothPlan, type ToothPlan } from "@/lib/tooth-plan";
import { useEffect, useMemo, useRef, useState, type CSSProperties, } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getActiveMembership } from "@/lib/workspace-membership";
import DentayaIcon from "@/app/DentayaIcon";
import "./case-register.css";
import { dentayaError, isFutureDate } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { requestIdentity, type RequestIdentity } from "@/lib/workflow-safety";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
type OrgType = "clinic" | "laboratory" | "courier";
type Organization = {
    role: string;
    demo_mode: boolean;
    id: string;
    name: string;
    org_type: OrgType;
};
type Patient = {
    id: string;
    external_ref: string | null;
    first_name: string;
    last_name: string;
};
type Lab = {
    id: string;
    name: string;
};
type LabQuoteMini = {
    case_id: string;
    amount: number;
    currency: string;
};
type ClinicFinanceMini = {
    case_id: string;
    patient_price: number;
    discount_amount: number;
    currency: string;
};
type CaseStatus = "new" | "accepted" | "design" | "approval" | "production" | "qc" | "ready" | "shipped" | "delivered" | "cancelled";
type CaseRow = {
    id: string;
    case_number: string;
    patient_id: string;
    clinic_org_id: string;
    lab_org_id: string | null;
    patient_reference: string;
    title: string;
    case_type: string;
    priority: "low" | "normal" | "high" | "urgent";
    status: CaseStatus;
    due_date: string | null;
    tooth_codes: string[];
    material: string | null;
    shade: string | null;
    updated_at: string;
};
type CaseForm = {
    patientId: string;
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
const emptyCaseForm: CaseForm = {
    patientId: "",
    labOrgId: "",
    caseType: "Crown",
    toothCodes: "",
    toothPlan: EMPTY_TOOTH_PLAN,
    material: "Zirconia",
    shade: "A2",
    dueDate: "",
    priority: "normal",
    clinicalNotes: "",
};
export default function CasesPage() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [organization, setOrganization] = useState<Organization | null>(null);
    const { workspace } = useWorkspaceSession();
    const canEdit = Boolean(organization && workspace?.id === organization.id && canManageClinicRecords(workspace)
        && canManageClinicRecords({type: organization.org_type, role: organization.role}));
    const [cases, setCases] = useState<CaseRow[]>([]);
    const [patients, setPatients] = useState<Patient[]>([]);
    const [labs, setLabs] = useState<Lab[]>([]);
    const [labQuotes, setLabQuotes] = useState<LabQuoteMini[]>([]);
    const [clinicFinances, setClinicFinances] = useState<ClinicFinanceMini[]>([]);
    const [previewId, setPreviewId] = useState<string>();
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | CaseStatus>("all");
    const [message, setMessage] = useState("");
    const [showCreate, setShowCreate] = useState(false);
    const [caseForm, setCaseForm] = useState<CaseForm>(emptyCaseForm);
    const [caseBusy, setCaseBusy] = useState(false);
    const caseSubmitLock = useRef(false);
    const caseRequestId = useRef<RequestIdentity | null>(null);
    const pageLive = useRef(true);
    const activeScope = useRef('');
    const activeUser = useRef('');
    const caseFormOpen = useRef(false);
    const caseFormVersion = useRef(0);
    const [initialCase, setInitialCase] = useState<CaseForm>(emptyCaseForm);
    const dirty = showCreate && JSON.stringify(caseForm) !== JSON.stringify(initialCase);
    useUnsavedChanges(dirty || caseBusy, locale);
    const dialog = useRecordDialog(showCreate && canEdit, caseBusy, closeCreate);
    useEffect(() => {
        pageLive.current=true;
        let mounted = true;
        let caseChannel: RealtimeChannel | null = null;
        let patientChannel: RealtimeChannel | null = null;
        async function initialize() {
            const { data: authData, } = await supabase.auth
                .getSession();
            if(!mounted)return;
            const user = authData.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: membership, error: membershipError, } = await getActiveMembership(user.id);
            if (membershipError ||
                !membership) {
                setMessage(dentayaError(membershipError, "Aktif kurum bulunamadı."));
                setLoading(false);
                return;
            }
            const { data: orgData, error: orgError, } = await supabase
                .from("organizations")
                .select("id,name,org_type,demo_mode")
                .eq("id", membership.organization_id)
                .maybeSingle();
            if (orgError ||
                !orgData) {
                setMessage(dentayaError(orgError, "Kurum bilgisi alınamadı."));
                setLoading(false);
                return;
            }
            const currentOrg = { ...orgData, role: membership.role } as Organization;
            if(!mounted)return;
            activeUser.current=user.id;
            activeScope.current=`${user.id}:${currentOrg.id}`;
            setOrganization(currentOrg);
            if (currentOrg.org_type ===
                "courier") {
                setLoading(false);
                return;
            }
            await loadCases(currentOrg);
            if (currentOrg.org_type === "clinic") {
                await Promise.all([
                    loadPatients(currentOrg),
                    loadLabs(),
                ]);
            }
            if (!mounted) {
                return;
            }
            caseChannel =
                supabase
                    .channel(`cases-page-${currentOrg.id}`)
                    .on("postgres_changes", {
                    event: "*",
                    schema: "public",
                    table: "cases",
                }, () => {
                    loadCases(currentOrg);
                })
                    .subscribe();
            if (currentOrg.org_type ===
                "clinic") {
                patientChannel =
                    supabase
                        .channel(`case-patients-${currentOrg.id}`)
                        .on("postgres_changes", {
                        event: "*",
                        schema: "public",
                        table: "patients",
                        filter: `owning_org_id=eq.${currentOrg.id}`,
                    }, () => {
                        loadPatients(currentOrg);
                    })
                        .subscribe();
            }
            setLoading(false);
        }
        const {data:authSubscription}=supabase.auth.onAuthStateChange((_event,session)=>{
            if(activeUser.current&&session?.user.id!==activeUser.current){activeScope.current='';caseFormVersion.current++;}
        });
        initialize();
        return () => {
            mounted = false;
            pageLive.current=false;activeScope.current='';
            authSubscription.subscription.unsubscribe();
            if (caseChannel) {
                supabase.removeChannel(caseChannel);
            }
            if (patientChannel) {
                supabase.removeChannel(patientChannel);
            }
        };
    }, [router]);
    useEffect(() => {
        function recover() {
            if (!organization)
                return;
            void loadCases(organization);
            if (organization.org_type ===
                "clinic") {
                void loadPatients(organization);
                void loadLabs();
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
    }, [organization]);
    async function loadCases(org: Organization) {
        let query = supabase
            .from("cases")
            .select(`
          id,
          case_number,
          patient_id,
          clinic_org_id,
          lab_org_id,
          patient_reference,
          title,
          case_type,
          priority,
          status,
          due_date,
          tooth_codes,
          material,
          shade,
          updated_at
          `)
            .eq("demo_mode", org.demo_mode === true)
            .order("updated_at", {
            ascending: false,
        });
        if (org.org_type ===
            "clinic") {
            query =
                query.eq("clinic_org_id", org.id);
        }
        if (org.org_type ===
            "laboratory") {
            query =
                query.eq("lab_org_id", org.id);
        }
        const { data, error, } = await query;
        if (error) {
            setMessage(dentayaError(error));
            return;
        }
        const rows = (data ??
            []) as CaseRow[];
        setCases(rows);
        const caseIds = rows.map((item) => item.id);
        if (!caseIds.length) {
            setLabQuotes([]);
            setClinicFinances([]);
            return;
        }
        const { data: quoteRows } = await supabase
            .from("lab_case_quotes")
            .select("case_id,amount,currency")
            .in("case_id", caseIds);
        setLabQuotes((quoteRows ??
            []) as LabQuoteMini[]);
        if (org.org_type ===
            "clinic") {
            const { data: financeRows, } = await supabase
                .from("clinic_case_finance")
                .select("case_id,patient_price,discount_amount,currency")
                .in("case_id", caseIds);
            setClinicFinances((financeRows ??
                []) as ClinicFinanceMini[]);
        }
        else {
            setClinicFinances([]);
        }
    }
    async function loadPatients(org: Organization) {
        const { data, error, } = await supabase
            .from("patients")
            .select(`
        id,
        external_ref,
        first_name,
        last_name
        `)
            .eq("owning_org_id", org.id).eq("demo_mode", org.demo_mode === true)
            .order("created_at", {
            ascending: false,
        });
        if (error) {
            setMessage(dentayaError(error));
            return;
        }
        const rows = (data ??
            []) as Patient[];
        setPatients(rows);
        setCaseForm((current) => ({
            ...current,
            patientId: current.patientId ||
                rows[0]?.id ||
                "",
        }));
    }
    async function loadLabs() {
        const { data, error, } = await supabase
            .from("organizations")
            .select("id,name")
            .eq("org_type", "laboratory")
            .eq("directory_visible", true)
            .order("name").limit(120);
        if (error) {
            setMessage(dentayaError(error));
            return;
        }
        const rows = (data ??
            []) as Lab[];
        setLabs(rows);
        setCaseForm((current) => ({
            ...current,
            labOrgId: current.labOrgId ||
                rows[0]?.id ||
                "",
        }));
    }
    function openCreate() {
        if (!canEdit || caseSubmitLock.current || caseFormOpen.current) return;
        caseFormOpen.current=true;caseFormVersion.current++;caseRequestId.current=null;
        const initial = { ...emptyCaseForm, patientId: patients[0]?.id ?? "", labOrgId: labs[0]?.id ?? "" };
        setInitialCase(initial);
        setCaseForm(initial);
        setMessage("");
        setShowCreate(true);
    }
    function closeCreate() {
        if (caseSubmitLock.current || (dirty && !window.confirm(workflowText(locale, "Kaydedilmemiş değişiklikler var. Bu ekrandan ayrılmak istiyor musunuz?")))) return;
        caseFormOpen.current=false;caseFormVersion.current++;setShowCreate(false);
    }
    async function createCase() {
        if (!canEdit || caseSubmitLock.current || !caseFormOpen.current || !organization || !activeScope.current) {
            return;
        }
        if (!caseForm.patientId) {
            setMessage("Hasta seç.");
            return;
        }
        if (!caseForm.labOrgId) {
            setMessage("Laboratuvar seç.");
            return;
        }
        const patient = patients.find((item) => item.id ===
            caseForm.patientId);
        if (!patient) {
            setMessage("Seçilen hasta bulunamadı.");
            return;
        }
        const toothCodes = [...new Set(caseForm.toothCodes
            .split(/[,\s]+/)
            .map((value) => value.trim())
            .filter(Boolean))];
        if (toothCodes.length ===
            0) {
            setMessage("En az bir diş numarası yaz. Örnek: 16");
            return;
        }
        if (toothCodes.length > 32 ||
            toothCodes.some((value) => !/^(?:[1-4][1-8]|[5-8][1-5])$/.test(value))) {
            setMessage("FDI diş numaralarını kontrol et. Örnek: 11, 16, 21, 46");
            return;
        }
        if (caseForm.dueDate &&
            !isFutureDate(caseForm.dueDate)) {
            setMessage("Yeni vakanın termin tarihi bugün veya daha ileri bir tarih olmalı.");
            return;
        }
        if (writeToothPlan(caseForm.clinicalNotes, caseForm.toothPlan, toothCodes).length > 4000) {
            setMessage("Klinik notunu kısaltın; diş planıyla birlikte kayıt sınırı aşılıyor.");
            return;
        }
        if (typeof navigator !==
            "undefined" &&
            !navigator.onLine) {
            setMessage("İnternet bağlantısı yok. Vakayı oluşturmadan önce bağlantının gelmesini bekle.");
            return;
        }
        caseSubmitLock.current =
            true;
        const submittedForm=caseForm,submittedScope=activeScope.current,submittedVersion=caseFormVersion.current;
        const identity = requestIdentity(caseRequestId.current, { scope:submittedScope, organization:organization.id, patient: patient.id, caseForm:submittedForm });
        caseRequestId.current = identity;
        const requestId = identity.id;
        const current=()=>pageLive.current&&activeScope.current===submittedScope&&caseFormVersion.current===submittedVersion&&caseRequestId.current===identity;
        setCaseBusy(true);
        setMessage("");
        try {
        const { data, error, } = await supabase.rpc("create_case_from_patient", {
            p_patient_id: patient.id,
            p_lab_org_id: submittedForm.labOrgId,
            p_title: `${submittedForm.caseType} · ${patient.first_name} ${patient.last_name}`,
            p_case_type: submittedForm.caseType,
            p_tooth_codes: toothCodes,
            p_material: submittedForm.material.trim() ||
                null,
            p_shade: submittedForm.shade.trim() ||
                null,
            p_due_date: submittedForm.dueDate ||
                null,
            p_clinical_notes: writeToothPlan(submittedForm.clinicalNotes, submittedForm.toothPlan, toothCodes),
            p_priority: submittedForm.priority,
            p_request_id: requestId,
        });
        if(!current())return;
        if (error) {
            setMessage(dentayaError(error));
            return;
        }
        const caseId = typeof data ===
            "string"
            ? data
            : "";
        if (!caseId) {
            setMessage(workflowText(getLocale(), "Vaka kaydı doğrulanamadı. Bilgileriniz korundu; tekrar deneyin."));
            return;
        }
        caseRequestId.current = null;
        caseFormOpen.current=false;caseFormVersion.current++;
        setShowCreate(false);
        router.push(`/cases/${caseId}`);
        } catch(error) {
            if(current())setMessage(dentayaError(error));
        } finally {
            caseSubmitLock.current=false;
            if(pageLive.current)setCaseBusy(false);
        }
    }
    const patientMap = useMemo(() => new Map(patients.map((patient) => [
        patient.id,
        `${patient.first_name} ${patient.last_name}`,
    ])), [patients]);
    const labMap = useMemo(() => new Map(labs.map((lab) => [
        lab.id,
        lab.name,
    ])), [labs]);
    const quoteMap = useMemo(() => new Map(labQuotes.map((quote) => [
        quote.case_id,
        quote,
    ])), [labQuotes]);
    const financeMap = useMemo(() => new Map(clinicFinances.map((finance) => [
        finance.case_id,
        finance,
    ])), [clinicFinances]);
    const filteredCases = useMemo(() => {
        const needle = search
            .trim()
            .toLocaleLowerCase("tr-TR");
        return cases.filter((item) => {
            if (statusFilter !==
                "all" &&
                item.status !==
                    statusFilter) {
                return false;
            }
            if (!needle) {
                return true;
            }
            const text = [
                item.case_number,
                item.patient_reference,
                item.title,
                item.case_type,
                item.material,
                item.shade,
                patientMap.get(item.patient_id),
                item.lab_org_id
                    ? labMap.get(item.lab_org_id)
                    : null,
            ]
                .filter(Boolean)
                .join(" ")
                .toLocaleLowerCase("tr-TR");
            return text.includes(needle);
        });
    }, [
        cases,
        search,
        statusFilter,
        patientMap,
        labMap,
    ]);
    const preview = filteredCases.find(item => item.id === previewId) ?? filteredCases[0];
    const activeCount = cases.filter((item) => ![
        "delivered",
        "cancelled",
    ].includes(item.status)).length;
    const designCount = cases.filter((item) => item.status ===
        "design" ||
        item.status ===
            "approval").length;
    const productionCount = cases.filter((item) => item.status ===
        "production" ||
        item.status ===
            "qc" ||
        item.status ===
            "ready").length;
    if (loading) return <LoadingExperience title="Vakalar yükleniyor..."/>;
    if (!organization ||
        organization.org_type ===
            "courier") {
        return (
            <UiNode as="main" className="case-register">
                <UiNode as="header" className="cases-header">
                    <DentayaIcon name="case" size={18}/>
                    <UiNode as="h1">Vakalar</UiNode>
                    <Link href="/" className="case-register-action">Ana panele dön</Link>
                </UiNode>
                <UiNode as="p" className="case-register-empty">Vaka çalışma alanı klinik ve laboratuvar hesapları içindir.</UiNode>
            </UiNode>
        );
    }
    const isClinic = organization.org_type === "clinic";
    return (
      <UiNode as="main" className="case-register">
        <UiNode as="header" className="cases-header">
            <DentayaIcon name="case" size={18}/>
            <UiNode as="h1">{isClinic ? "Klinik Vakaları" : "Laboratuvar Vakaları"}</UiNode>
            {canEdit && <UiNode as="div" className="case-register-actions">
                <UiNode as="button" type="button" disabled={caseBusy} onClick={openCreate} className="case-register-action case-register-primary">
                    <DentayaIcon name="case" size={15}/>{uiText("Yeni Vaka")}
                </UiNode>
            </UiNode>}
        </UiNode>

        {message && !showCreate && <UiNode as="p" className="case-register-notice" role="status">{message}</UiNode>}

        <UiNode as="section" aria-label="Arama ve filtreler" className="case-toolbar">
            <UiNode as="input" type="search" value={search} onChange={event => setSearch(event.target.value)}
                aria-label="Vaka, hasta referansı, materyal veya laboratuvar ara"
                placeholder="Vaka, hasta referansı, materyal veya laboratuvar ara"/>
            <UiNode as="select" aria-label="Vaka durumu" value={statusFilter} onChange={event => setStatusFilter(event.target.value as "all" | CaseStatus)}>
                <UiNode as="option" value="all">Tüm durumlar</UiNode>
                {(["new", "accepted", "design", "approval", "production", "qc", "ready", "shipped", "delivered", "cancelled"] as const).map(status =>
                    <UiNode as="option" key={status} value={status}>{uiText(statusLabel(status))}</UiNode>)}
            </UiNode>
        </UiNode>

        <UiNode as="div" className="case-register-body">
        <UiNode as="section" aria-label="Vakalar" className="case-register-table">
            <UiNode as="table">
                <UiNode as="thead"><UiNode as="tr">
                    <UiNode as="th" scope="col">Vaka</UiNode>
                    <UiNode as="th" scope="col">{isClinic ? "Hasta" : "Vaka / Hasta Ref"}</UiNode>
                    <UiNode as="th" scope="col">Diş</UiNode>
                    <UiNode as="th" scope="col">Materyal</UiNode>
                    {isClinic && <UiNode as="th" scope="col">Laboratuvar</UiNode>}
                    <UiNode as="th" scope="col">Durum</UiNode>
                    <UiNode as="th" scope="col">Termin</UiNode>
                    <UiNode as="th" scope="col">Son güncelleme</UiNode>
                    <UiNode as="th" scope="col">{isClinic ? "Hasta & Lab Fiyatı" : "Lab fiyatı"}</UiNode>
                </UiNode></UiNode>
                <UiNode as="tbody">{filteredCases.map((item, index) => {
                    const patient = isClinic ? patientMap.get(item.patient_id) || item.patient_reference : item.patient_reference;
                    const lab = item.lab_org_id ? labMap.get(item.lab_org_id) : null;
                    const finance = financeMap.get(item.id);
                    const quote = quoteMap.get(item.id);
                    return (
                        <UiNode as="tr" key={item.id} className="case-row" data-selected={preview?.id === item.id}
                            onClick={() => setPreviewId(item.id)}>
                            <UiNode as="td">
                                <Link href={`/cases/${item.id}`} className="case-register-open">
                                    <UiNode as="strong"><UserText>{item.case_number}</UserText></UiNode>
                                    <UiNode as="small"><UserText>{item.title}</UserText></UiNode>
                                </Link>
                            </UiNode>
                            <UiNode as="td"><UserText>{patient}</UserText></UiNode>
                            <UiNode as="td">
                                <UiNode as="button" className="case-tooth-select" type="button" translateChildren={false}
                                    aria-controls="case-arch" aria-pressed={preview?.id === item.id}
                                    {...tableRowNavigation(filteredCases, index, preview?.id, setPreviewId)}>
                                    {item.tooth_codes.join(", ") || "—"}
                                </UiNode>
                            </UiNode>
                            <UiNode as="td"><UserText>{item.material ?? "—"}</UserText></UiNode>
                            {isClinic && <UiNode as="td">{lab ? <UserText>{lab}</UserText> : uiText("Atanmadı")}</UiNode>}
                            <UiNode as="td"><UiNode as="span" className="case-register-state" data-status={item.status}>{uiText(statusLabel(item.status))}</UiNode></UiNode>
                            <UiNode as="td">{item.due_date ? formatDate(item.due_date, intlLocale()) : "—"}</UiNode>
                            <UiNode as="td">{formatDateTime(item.updated_at, intlLocale())}</UiNode>
                            <UiNode as="td" className="case-register-price">
                                {isClinic && <><UserText>{finance ? money(finance.patient_price - finance.discount_amount, intlLocale(), finance.currency) : "—"}</UserText>{" / "}</>}
                                <UserText>{quote ? money(quote.amount, intlLocale(), quote.currency) : "—"}</UserText>
                            </UiNode>
                        </UiNode>
                    );
                })}</UiNode>
            </UiNode>
            {!filteredCases.length && <UiNode as="div" className="case-register-empty" role="status">
                {cases.length ? "Sonuç bulunamadı." : isClinic ? "Henüz vaka oluşturulmadı" : "Henüz gelen vaka yok"}
            </UiNode>}
        </UiNode>

        {preview && <UiNode as="aside" id="case-arch" className="case-arch" aria-labelledby="case-arch-title">
            <UiNode as="h2" id="case-arch-title"><UserText>{preview.case_number}</UserText></UiNode>
            <UiNode as="p"><UserText>{isClinic ? patientMap.get(preview.patient_id) || preview.patient_reference : preview.patient_reference}</UserText></UiNode>
            <UiNode as="p" className="case-arch-codes" translateChildren={false} dir="ltr"><UiMessage source="Seçilen FDI: {0}" values={[preview.tooth_codes.join(', ') || '—']} userValues={[]}/></UiNode>
            <FdiArchPreview codes={preview.tooth_codes}/>
        </UiNode>}
        </UiNode>

        <UiNode as="footer" className="case-register-status">
            <CaseCount label={uiText("Toplam")} value={cases.length}/>
            <CaseCount label={uiText("Aktif")} value={activeCount}/>
            <CaseCount label="Tasarım / Onay" value={designCount}/>
            <CaseCount label={uiText("Üretim")} value={productionCount}/>
            <UiNode as="span" className="case-register-result">{filteredCases.length} / {cases.length}</UiNode>
        </UiNode>

      {canEdit && showCreate && (<UiNode as="div" style={modalOverlay}>
          <UiNode as="section" role="dialog" ref={dialog} tabIndex={-1} aria-busy={caseBusy} aria-modal="true" aria-labelledby="case-create-title" style={modalCard}>
            <UiNode as="div" style={modalHeader}>
              <UiNode as="h2" id="case-create-title" style={modalTitle}>Laboratuvara gönder</UiNode>

              <UiNode as="button" type="button" disabled={caseBusy} onClick={closeCreate} style={closeButton}>
                {uiText(" Kapat ")}</UiNode>
            </UiNode>

            <UiNode as="fieldset" disabled={caseBusy} className="case-modal-grid" style={{...modalGrid,border:0,padding:0,margin:0,minWidth:0}}>
              <UiNode as="label" style={field}>
                <UiNode as="span" style={fieldLabel}>
                  {uiText(" Hasta ")}</UiNode>

                <UiNode as="select" value={caseForm.patientId} onChange={(event) => setCaseForm((current) => ({
                ...current,
                patientId: event.target.value,
            }))} style={input}>
                  <UiNode as="option" value="">
                    Hasta seç
                  </UiNode>

                  {patients.map((patient) => (<UiNode as="option" key={patient.id} value={patient.id}>
                        <UserText>{patient.first_name}</UserText>{" "}
                        <UserText>{patient.last_name}</UserText> ·{" "}
                        {patient.external_ref ??
                    "Hasta"}
                      </UiNode>))}
                </UiNode>
              </UiNode>

              <UiNode as="label" style={field}>
                <UiNode as="span" style={fieldLabel}>
                  {uiText(" Laboratuvar ")}</UiNode>

                <UiNode as="select" value={caseForm.labOrgId} onChange={(event) => setCaseForm((current) => ({
                ...current,
                labOrgId: event.target.value,
            }))} style={input}>
                  <UiNode as="option" value="">
                    Laboratuvar seç
                  </UiNode>

                  {labs.map((lab) => (<UiNode as="option" key={lab.id} value={lab.id}>
                        <UserText>{lab.name}</UserText>
                      </UiNode>))}
                </UiNode>
              </UiNode>

              <UiNode as="label" style={field}>
                <UiNode as="span" style={fieldLabel}>
                  Vaka Türü
                </UiNode>

                <UiNode as="select" value={caseForm.caseType} onChange={(event) => setCaseForm((current) => ({
                ...current,
                caseType: event.target.value,
            }))} style={input}>
                  <UiNode as="option" value="Crown">
                    Kron
                  </UiNode>
                  <UiNode as="option" value="Bridge">
                    {uiText(" Köprü ")}</UiNode>
                  <UiNode as="option" value="Implant Crown">
                    İmplant Üstü Kron
                  </UiNode>
                  <UiNode as="option" value="Veneer">
                    Lamine / Veneer
                  </UiNode>
                  <UiNode as="option" value="Inlay / Onlay">
                    Inlay / Onlay
                  </UiNode>
                  <UiNode as="option" value="Denture">
                    Protez
                  </UiNode>
                </UiNode>
              </UiNode>

              <ToothChart selected={caseForm.toothCodes.split(/[,\s]+/).filter(Boolean)} plan={caseForm.toothPlan} disabled={caseBusy} onChange={(codes, plan) => setCaseForm(current => ({ ...current, toothCodes: codes.join(', '), toothPlan: plan, caseType: plan.links.length ? 'Bridge' : current.caseType }))}/>

              <Field label="Materyal" value={caseForm.material} placeholder="Zirconia" onChange={(value) => setCaseForm((current) => ({
                ...current,
                material: value,
            }))}/>

              <Field label={uiText("Renk")} value={caseForm.shade} placeholder="A2" onChange={(value) => setCaseForm((current) => ({
                ...current,
                shade: value,
            }))}/>

              <Field label="Termin" value={caseForm.dueDate} placeholder="" type="date" onChange={(value) => setCaseForm((current) => ({
                ...current,
                dueDate: value,
            }))}/>

              <UiNode as="label" style={field}>
                <UiNode as="span" style={fieldLabel}>
                  {uiText(" Öncelik ")}</UiNode>

                <UiNode as="select" value={caseForm.priority} onChange={(event) => setCaseForm((current) => ({
                ...current,
                priority: event.target.value as CaseForm["priority"],
            }))} style={input}>
                  <UiNode as="option" value="low">
                    Düşük
                  </UiNode>
                  <UiNode as="option" value="normal">
                    {uiText(" Normal ")}</UiNode>
                  <UiNode as="option" value="high">
                    Yüksek
                  </UiNode>
                  <UiNode as="option" value="urgent">
                    {uiText(" Acil ")}</UiNode>
                </UiNode>
              </UiNode>

              <UiNode as="label" style={wideField}>
                <UiNode as="span" style={fieldLabel}>
                  Klinik Not
                </UiNode>

                <UiNode as="textarea" value={caseForm.clinicalNotes} onChange={(event) => setCaseForm((current) => ({
                ...current,
                clinicalNotes: event.target.value,
            }))} placeholder="Laboratuvar briefi" style={textarea}/>
              </UiNode>
            </UiNode>

            {patients.length ===
                0 && (<UiNode as="div" style={warningBox}>
                Klinik hasta
                listesi boş. Önce
                Hastalar
                bölümünden kayıt
                oluştur.
              </UiNode>)}

            {labs.length ===
                0 && (<UiNode as="div" style={warningBox}>
                Görünür laboratuvar
                bulunamadı.
              </UiNode>)}

            {message&&<UiNode as="div" role="alert" style={messageBox}>{message}</UiNode>}
            <UiNode as="div" style={modalActions}>
              <UiNode as="button" type="button" disabled={caseBusy} onClick={closeCreate} style={secondaryButton}>
                Vazgeç
              </UiNode>

              <UiNode as="button" type="button" disabled={caseBusy ||
                patients.length ===
                    0 ||
                labs.length ===
                    0} onClick={createCase} style={primaryButton}>
                {caseBusy
                ? "Gönderiliyor..."
                : "Vakayı Gönder"}
              </UiNode>
            </UiNode>
          </UiNode>
        </UiNode>)}
    </UiNode>);
}
function Field({ label, value, onChange, placeholder, type = "text", }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    type?: string;
}) {
    const { t: uiText } = useTranslation();
    return (<UiNode as="label" style={field}>
      <UiNode as="span" style={fieldLabel}>
        {uiText(label)}
      </UiNode>

      <UiNode as="input" type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} style={input}/>
    </UiNode>);
}
function CaseCount({ label, value }: { label: string; value: number }) {
    const { t: uiText } = useTranslation();
    return <UiNode as="span"><UiNode as="strong">{value}</UiNode> {uiText(label)}</UiNode>;
}
function statusLabel(status: CaseStatus) {
    const labels: Record<CaseStatus, string> = {
        new: "Yeni",
        accepted: "Kabul Edildi",
        design: "Tasarım",
        approval: "Onay Bekliyor",
        production: "Üretim",
        qc: "Kalite Kontrol",
        ready: "Hazır",
        shipped: "Gönderildi",
        delivered: "Teslim Edildi",
        cancelled: "İptal",
    };
    return labels[status];
}
function formatDate(value: string, localeTag: string) {
    return new Date(value).toLocaleDateString(localeTag);
}
function formatDateTime(value: string, localeTag: string) {
    return new Date(value).toLocaleString(localeTag, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}
const primaryButton: CSSProperties = {
    minHeight: 31,
    padding: "5px 11px",
    border: "1px solid var(--dy-accent)",
    borderRadius: 3,
    background: "var(--dy-accent)",
    color: "var(--dy-accent-contrast)",
    fontWeight: 600,
    cursor: "pointer",
};
const secondaryButton: CSSProperties = {
    ...primaryButton,
    borderColor: "var(--dy-border)",
    background: "var(--dy-surface)",
    color: "var(--dy-text)",
};
const messageBox: CSSProperties = {
    margin: "8px 0 0",
    padding: 8,
    color: "var(--dy-text)",
    border: "1px solid var(--dy-border)",
    background: "var(--dy-surface2)",
};
const modalOverlay: CSSProperties = {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    padding: "20px",
    display: "grid",
    placeItems: "center",
    background: "rgba(17,22,29,.50)",
};
const modalCard: CSSProperties = {
    width: "min(780px,96vw)",
    maxHeight: "92vh",
    overflowY: "auto",
    padding: "12px",
    color: "var(--dy-text)",
    background: "var(--dy-surface)",
    border: "1px solid var(--dy-border)",
    borderRadius: 4,
    boxShadow: "0 6px 22px #0003",
};
const modalHeader: CSSProperties = {
    marginBottom: 11,
    paddingBottom: 8,
    borderBottom: "1px solid var(--dy-border)",
    display: "flex",
    justifyContent: "space-between",
    gap: "20px",
    alignItems: "flex-start",
};
const modalTitle: CSSProperties = {
    margin: 0,
    fontSize: 16,
    fontWeight: 650,
};
const closeButton: CSSProperties = secondaryButton;
const modalGrid: CSSProperties = {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "10px",
};
const field: CSSProperties = {
    display: "grid",
    gap: "6px",
};
const wideField: CSSProperties = {
    ...field,
    gridColumn: "1 / -1",
};
const fieldLabel: CSSProperties = {
    color: "var(--dy-muted, #91a3ae)",
    fontSize: "14px",
    fontWeight: 750,
};
const input: CSSProperties = {
    width: "100%",
    minHeight: 30,
    padding: "5px 8px",
    color: "var(--dy-text)",
    background: "var(--dy-input)",
    border: "1px solid var(--dy-border)",
    borderRadius: 3,
};
const textarea: CSSProperties = {
    ...input,
    minHeight: "92px",
    resize: "vertical",
    lineHeight: 1.5,
};
const modalActions: CSSProperties = {
    marginTop: "17px",
    display: "flex",
    justifyContent: "flex-end",
    gap: "8px",
};
const warningBox: CSSProperties = {
    marginTop: "12px",
    padding: "11px",
    color: "#eed690",
    background: "#292313",
    border: "1px solid #66572d",
    borderRadius: "9px",
    fontSize: "14px",
};

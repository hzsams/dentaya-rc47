"use client";
import { financeCaseParameter, formatCaseAmount as money } from "@/lib/case-finance";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { getLocale, useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useRef, useState, } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import ConnectionStatus from "@/app/ConnectionStatus";
import { cents, moneyInput, paymentStateError } from "@/lib/workflow-safety";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import DentayaIcon from "@/app/DentayaIcon";
import "./finance-workspace.css";
type Org = {
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
};
type CaseRow = {
    id: string;
    case_number: string;
    clinic_org_id: string;
    lab_org_id: string | null;
    patient_reference: string;
    title: string;
    case_type: string;
    priority: string;
    status: string;
    tooth_codes: string[];
    material: string | null;
    shade: string | null;
};
type LabQuote = {
    id: string;
    case_id: string;
    amount: number;
    currency: "TRY" | "EUR" | "USD";
    status: "draft" | "sent" | "accepted" | "rejected";
    notes: string | null;
    basis: Record<string, unknown>;
    updated_at: string;
};
type ClinicFinance = {
    id: string;
    case_id: string;
    patient_price: number;
    discount_amount: number;
    paid_amount: number;
    currency: "TRY" | "EUR" | "USD";
    payment_status: "quote" | "pending" | "partial" | "paid" | "cancelled";
    overhead_pct: number;
    target_margin_pct: number;
    updated_at: string;
    notes: string | null;
};
const CASE_BASE: Record<string, number> = {
    crown: 1800,
    bridge: 2800,
    veneer: 2200,
    "implant crown": 3200,
    "inlay / onlay": 1700,
    denture: 4500,
    "night guard": 1500,
};
export default function FinancePage() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const router = useRouter();
    const [org, setOrg] = useState<Org | null>(null);
    const [userId, setUserId] = useState("");
    const [cases, setCases] = useState<CaseRow[]>([]);
    const [quotes, setQuotes] = useState<LabQuote[]>([]);
    const [finances, setFinances] = useState<ClinicFinance[]>([]);
    const [selectedId, setSelectedId] = useState("");
    const [queryText, setQueryText] = useState("");
    const [missingCase, setMissingCase] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [dataReady, setDataReady] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const readLock = useRef(false);
    const [role, setRole] = useState("");
    const saveLock = useRef(false);
    const loadSequence = useRef(0);
    const [baseline, setBaseline] = useState("");
    const [message, setMessage] = useState("");
    const [quoteAmount, setQuoteAmount] = useState("");
    const [quoteStatus, setQuoteStatus] = useState<LabQuote["status"]>("draft");
    const [quoteNotes, setQuoteNotes] = useState("");
    const [patientPrice, setPatientPrice,] = useState("");
    const [discount, setDiscount] = useState("0");
    const [paid, setPaid] = useState("0");
    const [paymentStatus, setPaymentStatus,] = useState<ClinicFinance["payment_status"]>("quote");
    const [overhead, setOverhead] = useState("20");
    const [targetMargin, setTargetMargin] = useState("35");
    const [financeNotes, setFinanceNotes,] = useState("");
    useEffect(() => {
        let active = true;
        async function init() {
            const { data: auth } = await supabase.auth
                .getSession();
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            setUserId(user.id);
            const { data: membership } = await getActiveMembership(user.id);
            if (!membership) {
                setMessage("Aktif kurum bulunamadı.");
                setLoading(false);
                return;
            }
            const { data: orgData } = await supabase
                .from("organizations")
                .select("id,name,org_type")
                .eq("id", membership.organization_id)
                .maybeSingle();
            if (!orgData) {
                setMessage("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            setRole(membership.role);
            const current = orgData as Org;
            if (current.org_type ===
                "courier") {
                router.replace("/logistics");
                return;
            }
            if (!active)
                return;
            setOrg(current);
            await loadAll(current);
            setLoading(false);
        }
        void init();
        return () => {
            active = false;
        };
    }, [router]);
    async function loadAll(current: Org): Promise<boolean> {
        if (readLock.current) return false;
        readLock.current = true;
        setRefreshing(true);
        const sequence = ++loadSequence.current;
        try {
            const requested = financeCaseParameter(window.location.search);
            const scopedCases = () => {
                const query = supabase.from("cases")
                    .select("id,case_number,clinic_org_id,lab_org_id,patient_reference,title,case_type,priority,status,tooth_codes,material,shade")
                    .neq("status", "cancelled");
                return current.org_type === "clinic" ? query.eq("clinic_org_id", current.id) : query.eq("lab_org_id", current.id);
            };
            const { data: caseData, error: caseError } = await scopedCases().order("updated_at", { ascending: false }).limit(250);
            if (caseError) throw caseError;
            const rows = (caseData ?? []) as CaseRow[];
            if (requested && !rows.some(item => item.id === requested)) {
                const linked = await scopedCases().eq("id", requested).maybeSingle();
                if (linked.error) throw linked.error;
                if (linked.data?.id === requested) rows.unshift(linked.data as CaseRow);
            }
            const ids = rows.map(item => item.id);
            const [quoteResult, financeResult] = ids.length ? await Promise.all([
                supabase.from("lab_case_quotes").select("id,case_id,amount,currency,status,notes,basis,updated_at").in("case_id", ids),
                current.org_type === "clinic" ? supabase.from("clinic_case_finance")
                    .select("id,case_id,patient_price,discount_amount,paid_amount,currency,payment_status,overhead_pct,target_margin_pct,notes,updated_at").in("case_id", ids) : Promise.resolve({ data: [], error: null }),
            ]) : [{ data: [], error: null }, { data: [], error: null }];
            if (quoteResult.error || financeResult.error) throw quoteResult.error ?? financeResult.error;
            if (sequence !== loadSequence.current) return false;
            setCases(rows);
            setQuotes((quoteResult.data ?? []) as LabQuote[]);
            setFinances((financeResult.data ?? []) as ClinicFinance[]);
            const unavailable = requested !== null && !rows.some(item => item.id === requested);
            setMissingCase(unavailable);
            setSelectedId(currentId => unavailable ? "" : requested ??
                (rows.some(item => item.id === currentId) ? currentId : rows[0]?.id ?? ""));
            setDataReady(true);
            return true;
        } catch (error) {
            if (sequence === loadSequence.current) {
                setDataReady(false);
                setMessage(dentayaError(error, workflowText(getLocale(), "Muhasebe verileri alınamadı. Kayıtlar yeniden yüklenene kadar düzenleme kapalı.")));
            }
            return false;
        } finally {
            if (sequence === loadSequence.current) { readLock.current = false; setRefreshing(false); }
        }
    }
    const filtered = useMemo(() => {
        const search = queryText.trim().toLocaleLowerCase(intlLocale());
        if (!search) return cases;
        return cases.filter(item => [item.case_number, item.patient_reference, item.title, item.material,
            item.case_type, item.shade, ...item.tooth_codes].join(" ").toLocaleLowerCase(intlLocale()).includes(search));
    }, [queryText, cases, intlLocale]);
    const selected = useMemo(() => cases.find((item) => item.id ===
        selectedId) ?? null, [cases, selectedId]);
    const currentQuote = useMemo(() => quotes.find((item) => item.case_id ===
        selectedId) ?? null, [quotes, selectedId]);
    const currentFinance = useMemo(() => finances.find((item) => item.case_id ===
        selectedId) ?? null, [finances, selectedId]);
    useEffect(() => {
        if (!selected)
            return;
        if (org?.org_type ===
            "laboratory") {
            setQuoteAmount(currentQuote
                ? String(currentQuote.amount)
                : String(suggestedLabQuote(selected)));
            setQuoteStatus(currentQuote?.status ??
                "draft");
            setQuoteNotes(currentQuote?.notes ?? "");
            setBaseline(JSON.stringify([currentQuote ? String(currentQuote.amount) : String(suggestedLabQuote(selected)), currentQuote?.status ?? "draft", currentQuote?.notes ?? ""]));
            return;
        }
        const nextOverhead = currentFinance
            ? String(currentFinance.overhead_pct)
            : "20";
        const nextMargin = currentFinance
            ? String(currentFinance.target_margin_pct)
            : "35";
        setOverhead(nextOverhead);
        setTargetMargin(nextMargin);
        setDiscount(currentFinance
            ? String(currentFinance.discount_amount)
            : "0");
        setPaid(currentFinance
            ? String(currentFinance.paid_amount)
            : "0");
        setPaymentStatus(currentFinance?.payment_status ??
            "quote");
        setFinanceNotes(currentFinance?.notes ??
            "");
        const recommendation = currentQuote && currentQuote.currency !== (currentFinance?.currency ?? currentQuote.currency)
            ? 0 : suggestedPatientPrice(currentQuote?.amount ?? suggestedLabQuote(selected), Number(nextOverhead), Number(nextMargin));
        const nextPrice = currentFinance ? String(currentFinance.patient_price) : String(recommendation);
        setPatientPrice(nextPrice);
        setBaseline(JSON.stringify([nextPrice, String(currentFinance?.discount_amount ?? 0), String(currentFinance?.paid_amount ?? 0), currentFinance?.payment_status ?? "quote", nextOverhead, nextMargin, currentFinance?.notes ?? ""]));
    }, [
        selectedId,
        currentQuote,
        currentFinance,
        org?.org_type,
        selected,
    ]);
    const financeCurrency = currentFinance?.currency ?? currentQuote?.currency ?? "TRY";
    const quoteCurrency = currentQuote?.currency ?? "TRY";
    const canEdit = !!org && (org.org_type === "clinic" ? ["owner", "admin", "dentist", "assistant"] : ["owner", "admin", "technician"]).includes(role);
    const snapshot = org?.org_type === "laboratory" ? JSON.stringify([quoteAmount, quoteStatus, quoteNotes])
        : JSON.stringify([patientPrice, discount, paid, paymentStatus, overhead, targetMargin, financeNotes]);
    const dirty = !!selected && !!baseline && snapshot !== baseline;
    useUnsavedChanges(dirty, locale);
    function chooseCase(id: string) {
        if (saving || readLock.current || id === selectedId) return;
        if (dirty && !window.confirm(uiText(copy("Kaydedilmemiş fiyat değişiklikleri var. Değişikliklerden vazgeçip başka vakayı açmak istiyor musunuz?")))) return;
        const url = new URL(window.location.href);
        url.searchParams.set("case", id);
        window.history.replaceState(null, "", url.pathname + url.search);
        setMissingCase(false);
        setSelectedId(id);
        setMessage("");
    }
    async function saveLabQuote() {
        if (!org || org.org_type !== "laboratory" || !selected?.lab_org_id || !canEdit || !dataReady || readLock.current || saveLock.current) return;
        const amount = moneyInput(quoteAmount);
        if (amount === null) { setMessage(copy("Fiyatı en fazla 2 ondalık basamakla ve geçerli tutar sınırında yazın.")); return; }
        if (quoteStatus === "sent" && amount <= 0) { setMessage(copy("Kliniğe gönderilen laboratuvar fiyatı 0 olamaz.")); return; }
        if (quoteNotes.trim().length > 2000) { setMessage("Fiyat notu 2000 karakterden uzun olamaz."); return; }
        if (!navigator.onLine) { setMessage(copy("İnternet bağlantısı yok. Fiyat taslağınız bu ekranda korunuyor.")); return; }
        saveLock.current = true;
        setSaving(true);
        setMessage("");
        try {
            const fields = { amount, currency: quoteCurrency, status: quoteStatus, notes: quoteNotes.trim() || null,
                basis: { suggested_amount: suggestedLabQuote(selected), suggested_currency: "TRY", case_type: selected.case_type, material: selected.material, tooth_count: selected.tooth_codes.length, priority: selected.priority, engine: "rules_v1" },
                updated_by: userId || null, updated_at: new Date().toISOString() };
            const result = currentQuote ? await supabase.from("lab_case_quotes").update(fields)
                .eq("id", currentQuote.id).eq("lab_org_id", org.id).eq("updated_at", currentQuote.updated_at).select("id")
                : await supabase.from("lab_case_quotes").insert({ ...fields, case_id: selected.id, lab_org_id: org.id, clinic_org_id: selected.clinic_org_id, created_by: userId || null }).select("id");
            if (result.error?.code === "23505" || (!result.error && !result.data?.length)) {
                setMessage(copy("Fiyat başka bir oturumda değiştirildi veya işlem yetkiniz yok. Taslağınız korundu; güncel veriyi yeniden yükleyin.")); return;
            }
            if (result.error) throw result.error;
            setBaseline(snapshot);
            const refreshed = await loadAll(org);
            if (refreshed) setMessage("Laboratuvar fiyatı kaydedildi.");
        } catch (error) { setMessage(dentayaError(error)); }
        finally { saveLock.current = false; setSaving(false); }
    }
    async function saveClinicFinance() {
        if (!org || org.org_type !== "clinic" || !selected || !canEdit || !dataReady || readLock.current || saveLock.current) return;
        const price = moneyInput(patientPrice), discountValue = moneyInput(discount, true), paidValue = moneyInput(paid, true);
        if (price === null || discountValue === null || paidValue === null) { setMessage(copy("Fiyat, indirim ve tahsilatı en fazla 2 ondalık basamakla ve geçerli tutar sınırında yazın.")); return; }
        if (cents(discountValue) > cents(price)) { setMessage(copy("İndirim hasta fiyatını aşamaz.")); return; }
        if (cents(paidValue) > cents(price) - cents(discountValue)) { setMessage("Tahsilat, indirim sonrası net hasta fiyatını aşamaz."); return; }
        const statusError = paymentStateError(paymentStatus, price, discountValue, paidValue);
        if (statusError) { setMessage(copy(statusError)); return; }
        const overheadValue = Number(overhead || 0), marginValue = Number(targetMargin || 0);
        if (!Number.isFinite(overheadValue) || overheadValue < 0 || overheadValue > 500) { setMessage("Genel gider yüzdesi 0 ile 500 arasında olmalı."); return; }
        if (!Number.isFinite(marginValue) || marginValue < 0 || marginValue >= 100) { setMessage("Hedef marj yüzdesi 0 ile 100 arasında olmalı."); return; }
        if (financeNotes.trim().length > 2000) { setMessage("Muhasebe notu 2000 karakterden uzun olamaz."); return; }
        if (!navigator.onLine) { setMessage(copy("İnternet bağlantısı yok. Muhasebe taslağınız bu ekranda korunuyor.")); return; }
        saveLock.current = true;
        setSaving(true);
        setMessage("");
        try {
            const fields = { patient_price: price, discount_amount: discountValue, paid_amount: paidValue, currency: financeCurrency,
                payment_status: paymentStatus, overhead_pct: overheadValue, target_margin_pct: marginValue, notes: financeNotes.trim() || null,
                updated_by: userId || null, updated_at: new Date().toISOString() };
            const result = currentFinance ? await supabase.from("clinic_case_finance").update(fields)
                .eq("id", currentFinance.id).eq("clinic_org_id", org.id).eq("updated_at", currentFinance.updated_at).select("id")
                : await supabase.from("clinic_case_finance").insert({ ...fields, case_id: selected.id, clinic_org_id: org.id, created_by: userId || null }).select("id");
            if (result.error?.code === "23505" || (!result.error && !result.data?.length)) {
                setMessage(copy("Muhasebe kaydı başka bir oturumda değiştirildi veya işlem yetkiniz yok. Taslağınız korundu; güncel veriyi yeniden yükleyin.")); return;
            }
            if (result.error) throw result.error;
            setBaseline(snapshot);
            const refreshed = await loadAll(org);
            if (refreshed) setMessage("Hasta fiyatı ve ödeme kaydı güncellendi.");
        } catch (error) { setMessage(dentayaError(error)); }
        finally { saveLock.current = false; setSaving(false); }
    }
    if (loading) return <LoadingExperience title="Fiyatlandırma verileri yükleniyor…"/>;
    if (!org) {
        return (<UiNode as="main" className="finance-empty">
        {message ||
                "Muhasebe alanı açılamadı."}
      </UiNode>);
    }
    const isClinic = org.org_type ===
        "clinic";
    const comparableCost = currentQuote ? currentQuote.currency === financeCurrency : financeCurrency === "TRY";
    const labCost = comparableCost ? currentQuote?.amount ?? (selected ? suggestedLabQuote(selected) : 0) : 0;
    const clinicPrice = Number(patientPrice || 0);
    const clinicDiscount = Number(discount || 0);
    const netPatient = Math.max(0, clinicPrice -
        clinicDiscount);
    const grossProfit = netPatient -
        labCost;
    const grossMargin = netPatient > 0
        ? (grossProfit /
            netPatient) *
            100
        : 0;
    return (<UiNode as="main" className="finance-workspace">
      <ConnectionStatus />
      <UiNode as="header" className="finance-header">
        <UiNode as="h1">{isClinic ? "Klinik Hesapları" : "Laboratuvar Fiyatlandırması"}</UiNode>
        <UiNode as="div" className="finance-actions">
          <Link href="/cases" className="finance-secondary"><DentayaIcon name="case" size={14}/>{uiText("Vakalar")}</Link>
          <UiNode as="button" type="button" disabled={saving || refreshing}
            onClick={() => {
                if (!dirty || window.confirm(uiText(copy("Kaydedilmemiş değişikliklerden vazgeçip güncel kayıtları yüklemek istiyor musunuz?")))) {
                    setMessage("");
                    void loadAll(org);
                }
            }}
            className="finance-secondary"><DentayaIcon name="history" size={14}/>{copy("Güncel kayıtları yükle")}</UiNode>
        </UiNode>
      </UiNode>

      {missingCase && <UiNode as="div" role="alert" className="finance-notice">{uiText("Vaka bulunamadı veya bu vakayı görüntüleme yetkin yok.")}</UiNode>}
      {message && <UiNode as="div" className="finance-notice" role="status">{message}</UiNode>}
      {(!dataReady || !canEdit) && <UiNode as="div" className="finance-notice" role="status">{!canEdit ? copy("Bu rol muhasebe kayıtlarını görüntüleyebilir; düzenleme için yetkili ekip üyesine başvurun.") : copy("Kayıtlar tam yüklenmedi. Güncel veri alınana kadar kayıt işlemleri kapalı.")}</UiNode>}
      <UiNode as="dl" className="finance-stats">
        {isClinic ? (<>
            <Stat label="Lab maliyeti" value={comparableCost ? money(labCost, intlLocale(), financeCurrency) : copy("Para birimi farklı")} detail="Labın kliniğe verdiği fiyat"/>
            <Stat label="Hasta fiyatı" value={money(netPatient, intlLocale(), financeCurrency)} detail="İndirim sonrası"/>
            <Stat label="Brüt fark" value={comparableCost ? money(grossProfit, intlLocale(), financeCurrency) : "—"} detail="Vergi ve diğer giderler hariç"/>
            <Stat label="Brüt marj" value={comparableCost ? `${grossMargin.toFixed(1)}%` : "—"} detail="Kural tabanlı iş hesabı"/>
          </>) : (<>
            <Stat label="Aktif vaka" value={String(cases.length)}/>
            <Stat label="Teklifli" value={String(quotes.length)}/>
            <Stat label="Gönderilmiş" value={String(quotes.filter(item => item.status === "sent").length)}/>
            <Stat label="Kabul edilmiş" value={String(quotes.filter(item => item.status === "accepted").length)}/>
          </>)}
      </UiNode>

      <UiNode as="section" className="finance-shell">
        <UiNode as="aside" className="finance-case-list" aria-labelledby="finance-case-heading">
          <UiNode as="h2" id="finance-case-heading">{uiText("Vakalar")}</UiNode>
          <UiNode as="label" className="finance-case-search">
            <DentayaIcon name="search" size={15}/>
            <UiNode as="input" type="search" aria-label={uiText("Ara")} placeholder={uiText("Ara")} value={queryText} onChange={event => setQueryText(event.target.value)}/>
            <UiNode as="span" role="status">{filtered.length} / {cases.length}</UiNode>
          </UiNode>
          {filtered.length ? <UiNode as="div" className="finance-case-stack">
            <UiNode as="table" className="finance-case-table">
              <UiNode as="thead"><UiNode as="tr">
                <UiNode as="th" scope="col">{uiText("Vaka")}</UiNode>
                <UiNode as="th" scope="col">{isClinic ? "Hasta fiyatı" : "Lab fiyatı"}</UiNode>
              </UiNode></UiNode>
              <UiNode as="tbody">{filtered.map((item, index) => {
                  const quote = quotes.find(quoteItem => quoteItem.case_id === item.id);
                  const finance = finances.find(financeItem => financeItem.case_id === item.id);
                  const price = isClinic
                      ? finance && money(finance.patient_price - finance.discount_amount, intlLocale(), finance.currency)
                      : quote && money(quote.amount, intlLocale(), quote.currency);
                  return <UiNode as="tr" key={item.id} data-selected={selectedId === item.id}>
                    <UiNode as="th" scope="row">
                      <UiNode as="button" type="button" className="finance-case" aria-pressed={selectedId === item.id}
                        disabled={saving || refreshing} onClick={() => chooseCase(item.id)}
                        onKeyDown={event => {
                            const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 :
                                event.key === "Home" ? 0 : event.key === "End" ? filtered.length - 1 : null;
                            if (next === null) return;
                            event.preventDefault();
                            event.currentTarget.closest("tbody")?.querySelectorAll<HTMLButtonElement>(".finance-case")[next]?.focus();
                        }}>
                        <UiNode as="span" className="finance-case-number"><UserText>{item.case_number}</UserText></UiNode>
                        <UiNode as="strong"><UserText>{item.title}</UserText></UiNode>
                      </UiNode>
                    </UiNode>
                    <UiNode as="td" className="finance-amount">{price || "—"}</UiNode>
                  </UiNode>;
              })}</UiNode>
            </UiNode>
          </UiNode> : <UiNode as="p" className="finance-empty">{cases.length ? uiText("Sonuç bulunamadı.") : isClinic ? "Fiyatlandırılacak vaka yok" : "Lab fiyatı verilecek vaka yok"}</UiNode>}
        </UiNode>

        <UiNode as="section" className="finance-detail">
          {selected ? (<UiNode as="fieldset" disabled={saving || refreshing || !canEdit || !dataReady} className="finance-editor">
              <UiNode as="div" className="finance-detail-head">
                <UiNode as="div">
                  <Link href={`/cases/${encodeURIComponent(selected.id)}`} className="finance-case-number">
                    <UserText>{selected.case_number}</UserText>
                  </Link>
                  <UiNode as="h2" className="finance-detail-title">
                    {selected.title}
                  </UiNode>
                  <UiNode as="p" className="finance-detail-sub">
                    <UserText>{selected.patient_reference}</UserText> ·{" "}
                    {selected.case_type} ·{" "}
                    {selected.material ??
                "Materyal yok"} · FDI{" "}
                    {selected.tooth_codes.join(", ") || "—"}
                  </UiNode>
                </UiNode>

                <UiNode as="span" className="finance-record-status">
                  {statusLabel(selected.status)}
                </UiNode>
              </UiNode>

              {isClinic ? (<>
                  <SectionTitle title="Hasta fiyatını oluştur" description="Öneri, laboratuvar maliyeti + genel gider + hedef marj formülüyle hesaplanır. Son fiyatı klinik belirler."/>

                  <UiNode as="div" className="finance-two">
                    <ReadOnly label="Lab maliyeti" value={currentQuote
                    ? money(currentQuote.amount, intlLocale(), currentQuote.currency)
                    : `${money(suggestedLabQuote(selected), intlLocale(), "TRY")} tahmini`}/>

                    <ReadOnly label="Önerilen hasta fiyatı" value={comparableCost ? money(suggestedPatientPrice(labCost, Number(overhead || 0), Number(targetMargin || 0)), intlLocale(), financeCurrency) : copy("Para birimleri farklı; öneri hesaplanmadı")}/>
                  </UiNode>

                  <UiNode as="div" className="finance-two">
                    <Field label="Genel gider (%)">
                      <UiNode as="input" type="number" min={0} max={500} value={overhead} onChange={(event) => setOverhead(event.target
                    .value)} className="finance-input"/>
                    </Field>

                    <Field label="Hedef marj (%)">
                      <UiNode as="input" type="number" min={0} max={99} value={targetMargin} onChange={(event) => setTargetMargin(event.target
                    .value)} className="finance-input"/>
                    </Field>
                  </UiNode>

                  <SectionTitle title="Fiyat & Tahsilat"/>

                  <UiNode as="div" className="finance-two">
                    <Field label={copy("Hastaya verilen fiyat ({0})", [financeCurrency])}>
                      <UiNode as="input" type="number" min={0} step="0.01" value={patientPrice} onChange={(event) => setPatientPrice(event.target
                    .value)} className="finance-input"/>
                    </Field>

                    <Field label={copy("İndirim ({0})", [financeCurrency])}>
                      <UiNode as="input" type="number" min={0} step="0.01" value={discount} onChange={(event) => setDiscount(event.target
                    .value)} className="finance-input"/>
                    </Field>
                  </UiNode>

                  <UiNode as="div" className="finance-two">
                    <Field label={copy("Tahsil edilen ({0})", [financeCurrency])}>
                      <UiNode as="input" type="number" min={0} step="0.01" value={paid} onChange={(event) => setPaid(event.target
                    .value)} className="finance-input"/>
                    </Field>

                    <Field label="Ödeme durumu">
                      <UiNode as="select" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target
                    .value as ClinicFinance["payment_status"])} className="finance-input">
                        <UiNode as="option" value="quote">
                          Fiyat verildi
                        </UiNode>
                        <UiNode as="option" value="pending">
                          Ödeme bekliyor
                        </UiNode>
                        <UiNode as="option" value="partial">
                          Kısmi ödeme
                        </UiNode>
                        <UiNode as="option" value="paid">
                          Ödendi
                        </UiNode>
                        <UiNode as="option" value="cancelled">
                          {uiText(" İptal ")}</UiNode>
                      </UiNode>
                    </Field>
                  </UiNode>

                  <Field label="Muhasebe notu">
                    <UiNode as="textarea" value={financeNotes} onChange={(event) => setFinanceNotes(event.target
                    .value)} className="finance-textarea" placeholder="Ödeme, indirim veya özel fiyat notu…"/>
                  </Field>

                  <UiNode as="button" type="button" onClick={() => void saveClinicFinance()} disabled={saving || refreshing || !canEdit || !dataReady} className="finance-primary">
                    {saving
                    ? uiText("Kaydediliyor…")
                    : "Klinik Fiyatını Kaydet"}
                  </UiNode>
                </>) : (<>
                  <SectionTitle title="Lab Fiyat Asistanı" description="İş türü, materyal, diş sayısı ve önceliğe göre kural tabanlı bir başlangıç önerisi üretir. Teknisyen veya yönetici son fiyatı belirler."/>

                  <UiNode as="div" className="finance-two">
                    <ReadOnly label="Sistem önerisi" value={money(suggestedLabQuote(selected), intlLocale(), "TRY")}/>

                    <ReadOnly label="Diş / ünite" value={String(Math.max(1, selected.tooth_codes
                    .length))}/>
                  </UiNode>

                  <SectionTitle title="Teklif"/>

                  <UiNode as="div" className="finance-two">
                    <Field label={copy("Laboratuvar fiyatı ({0})", [quoteCurrency])}>
                      <UiNode as="input" type="number" min={0} step="0.01" value={quoteAmount} onChange={(event) => setQuoteAmount(event.target
                    .value)} className="finance-input"/>
                    </Field>

                    <Field label="Teklif durumu">
                      <UiNode as="select" value={quoteStatus} onChange={(event) => setQuoteStatus(event.target
                    .value as LabQuote["status"])} className="finance-input">
                        <UiNode as="option" value="draft">
                          {uiText(" Taslak ")}</UiNode>
                        <UiNode as="option" value="sent">
                          Kliniğe gönderildi
                        </UiNode>
                        <UiNode as="option" value="accepted">
                          {uiText(" Kabul edildi ")}</UiNode>
                        <UiNode as="option" value="rejected">
                          {uiText(" Reddedildi ")}</UiNode>
                      </UiNode>
                    </Field>
                  </UiNode>

                  <Field label="Teknik / fiyat notu">
                    <UiNode as="textarea" value={quoteNotes} onChange={(event) => setQuoteNotes(event.target
                    .value)} className="finance-textarea" placeholder="Materyal, özel komponent, express üretim veya ek iş notu…"/>
                  </Field>

                  <UiNode as="button" type="button" onClick={() => void saveLabQuote()} disabled={saving || refreshing || !canEdit || !dataReady} className="finance-primary">
                    {saving
                    ? uiText("Kaydediliyor…")
                    : "Lab Fiyatını Kaydet"}
                  </UiNode>
                </>)}
            </UiNode>) : (<UiNode as="div" className="finance-empty">
              Bir vaka seç.
            </UiNode>)}
        </UiNode>
      </UiNode>
    </UiNode>);
}
function suggestedLabQuote(item: CaseRow) {
    const key = item.case_type
        .trim()
        .toLowerCase();
    const base = CASE_BASE[key] ??
        1900;
    const units = Math.max(1, item.tooth_codes.length);
    const material = (item.material ??
        "")
        .toLowerCase();
    const materialFactor = material.includes("zircon")
        ? 1.12
        : material.includes("emax") ||
            material.includes("lithium")
            ? 1.18
            : material.includes("pmma")
                ? 0.78
                : 1;
    const priorityFactor = item.priority ===
        "urgent"
        ? 1.3
        : item.priority ===
            "high"
            ? 1.15
            : 1;
    return round50(base *
        Math.max(1, units * 0.82) *
        materialFactor *
        priorityFactor);
}
function suggestedPatientPrice(labCost: number, overheadPct: number, targetMarginPct: number) {
    const landed = labCost *
        (1 +
            Math.max(0, overheadPct) /
                100);
    const margin = clamp(targetMarginPct, 0, 90) / 100;
    if (margin >= 0.9) {
        return round50(landed * 10);
    }
    return round50(landed /
        Math.max(0.1, 1 - margin));
}
function round50(value: number) {
    return Math.round(value / 50) * 50;
}
function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, Number.isFinite(value)
        ? value
        : min));
}
function statusLabel(value: string) {
    return ({
        new: "Yeni",
        accepted: "Kabul",
        design: "Tasarım",
        approval: "Onay",
        production: "Üretim",
        qc: "Kalite Kontrol",
        ready: "Hazır",
        shipped: "Yolda",
        delivered: "Teslim",
    } as Record<string, string>)[value] ?? value;
}
function SectionTitle({ title, description, }: {
    title: string;
    description?: string;
}) {
    const { t: uiText } = useTranslation();
    return (<UiNode as="div" className="finance-section-heading">
      <UiNode as="h3">{uiText(title)}</UiNode>
      {description && <UiNode as="span">{description}</UiNode>}
    </UiNode>);
}
function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
    const { t: uiText } = useTranslation();
    return (<UiNode as="div" className="finance-stat" title={detail}>
      <UiNode as="dt">{uiText(label)}</UiNode>
      <UiNode as="dd">{value}</UiNode>
    </UiNode>);
}
function Field({ label, children, }: {
    label: string;
    children: React.ReactNode;
}) {
    const { t: uiText } = useTranslation();
    return (<UiNode as="label" className="finance-field">
      <UiNode as="span">
        {uiText(label)}
      </UiNode>
      {children}
    </UiNode>);
}
function ReadOnly({ label, value, }: {
    label: string;
    value: string;
}) {
    return (<UiNode as="div" className="finance-calculation">
      <UiNode as="span">
        {label}
      </UiNode>
      <UiNode as="strong">
        {value}
      </UiNode>
    </UiNode>);
}

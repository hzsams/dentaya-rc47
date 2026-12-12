"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import Link from "@/lib/i18n/UiLink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import DentayaIcon from "@/app/DentayaIcon";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError } from "@/lib/dentaya-errors";
import { buildOperationsAttention, buildOperationsMetrics, defaultOperationsSettings, type OperationsAttention, type OperationsCase, type OperationsOrgType, type OperationsReview, type OperationsSettings, type OperationsShipment, } from "@/lib/operations-center";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { canAccessWorkspaceRoute } from "../../../electron/workspace-policy.cjs";
import "./work-tracking.css";
type Organization = {
    id: string;
    name: string;
    org_type: OperationsOrgType;
};
type Membership = {
    organization_id: string;
    role: string;
};
type ViewFilter = "all" | "critical" | "case" | "shipment";
const CASE_SELECT = "id,case_number,title,status,priority,due_date,created_at,updated_at";
const REVIEW_SELECT = "case_id,version_number,status,submitted_at,reviewed_at,updated_at";
const SHIPMENT_SELECT = "id,case_id,tracking_code,status,eta_at,remaining_duration_seconds,delivered_at,updated_at";
export default function OperationsPage() {
    const { workspace } = useWorkspaceSession();
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [message, setMessage] = useState("");
    const [organization, setOrganization] = useState<Organization | null>(null);
    const [membership, setMembership] = useState<Membership | null>(null);
    const [userId, setUserId] = useState("");
    const [cases, setCases] = useState<OperationsCase[]>([]);
    const [reviews, setReviews] = useState<OperationsReview[]>([]);
    const [shipments, setShipments] = useState<OperationsShipment[]>([]);
    const [settings, setSettings] = useState<OperationsSettings>(defaultOperationsSettings("clinic"));
    const [filter, setFilter] = useState<ViewFilter>("all");
    const [query, setQuery] = useState("");
    const [capacityDraft, setCapacityDraft] = useState("24");
    const [warningDraft, setWarningDraft] = useState("80");
    const [savingCapacity, setSavingCapacity] = useState(false);
    const [capacityReady, setCapacityReady] = useState(false);
    const capacityLock = useRef(false);
    const capacityEdited = useRef(false);
    const [settingsVersion, setSettingsVersion] = useState<string | null>(null);
    const loadData = useCallback(async (org: Organization, showSpinner = false) => {
        setCapacityReady(false);
        if (showSpinner)
            setRefreshing(true);
        setMessage("");
        try {
            let caseQuery = supabase
                .from("cases")
                .select(CASE_SELECT)
                .order("updated_at", { ascending: false })
                .limit(400);
            if (org.org_type === "clinic")
                caseQuery = caseQuery.eq("clinic_org_id", org.id);
            if (org.org_type === "laboratory")
                caseQuery = caseQuery.eq("lab_org_id", org.id);
            const casePromise = org.org_type === "courier"
                ? Promise.resolve({ data: [], error: null })
                : caseQuery;
            const [caseResult, reviewResult, shipmentResult, settingsResult] = await Promise.all([
                casePromise,
                org.org_type === "courier"
                    ? Promise.resolve({ data: [], error: null })
                    : supabase
                        .from("case_design_reviews")
                        .select(REVIEW_SELECT + ",cases!inner(clinic_org_id,lab_org_id)")
                        .eq(org.org_type === "clinic" ? "cases.clinic_org_id" : "cases.lab_org_id", org.id)
                        .order("updated_at", { ascending: false })
                        .limit(700),
                supabase
                    .from("shipments")
                    .select(SHIPMENT_SELECT)
                    .or(`from_org_id.eq.${org.id},to_org_id.eq.${org.id},courier_org_id.eq.${org.id}`)
                    .order("updated_at", { ascending: false })
                    .limit(500),
                supabase
                    .from("organization_operations_settings")
                    .select("daily_case_capacity,warning_load_percent,target_turnaround_hours,updated_at")
                    .eq("organization_id", org.id)
                    .maybeSingle(),
            ]);
            if (caseResult.error)
                throw caseResult.error;
            if (reviewResult.error)
                throw reviewResult.error;
            if (shipmentResult.error)
                throw shipmentResult.error;
            if (settingsResult.error && settingsResult.error.code !== "PGRST116")
                throw settingsResult.error;
            const nextSettings = (settingsResult.data ?? defaultOperationsSettings(org.org_type)) as OperationsSettings;
            setCases((caseResult.data ?? []) as OperationsCase[]);
            setReviews((reviewResult.data ?? []) as OperationsReview[]);
            setShipments((shipmentResult.data ?? []) as OperationsShipment[]);
            setSettings(nextSettings);
            if (!capacityEdited.current) {
                setSettingsVersion(settingsResult.data?.updated_at ?? null);
                setCapacityDraft(String(nextSettings.daily_case_capacity));
                setWarningDraft(String(nextSettings.warning_load_percent));
            }
            setCapacityReady(true);
        }
        catch (error) {
            setMessage(dentayaError(error, "Operasyon verileri yüklenemedi."));
        }
        finally {
            if (showSpinner)
                setRefreshing(false);
        }
    }, []);
    useEffect(() => {
        let active = true;
        async function boot() {
            try {
                const { data: auth } = await supabase.auth.getSession();
                const user = auth.session?.user;
                if (!user) {
                    router.replace("/workspace");
                    return;
                }
                setUserId(user.id);
                const { data: membershipData, error: membershipError } = await getActiveMembership(user.id);
                if (membershipError)
                    throw membershipError;
                if (!membershipData)
                    throw new Error("Aktif kurum üyeliği bulunamadı.");
                const currentMembership = membershipData as Membership;
                const { data: orgData, error: orgError } = await supabase
                    .from("organizations")
                    .select("id,name,org_type")
                    .eq("id", currentMembership.organization_id)
                    .maybeSingle();
                if (orgError)
                    throw orgError;
                if (!orgData)
                    throw new Error("Kurum bulunamadı.");
                if (!active)
                    return;
                const currentOrg = orgData as Organization;
                setMembership(currentMembership);
                setOrganization(currentOrg);
                setSettings(defaultOperationsSettings(currentOrg.org_type));
                await loadData(currentOrg);
            }
            catch (error) {
                if (active)
                    setMessage(dentayaError(error, "Operasyon merkezi başlatılamadı."));
            }
            finally {
                if (active)
                    setLoading(false);
            }
        }
        void boot();
        return () => {
            active = false;
        };
    }, [loadData, router]);
    useEffect(() => {
        if (!organization)
            return;
        const channel = supabase
            .channel(`operations-${organization.id}`)
            .on("postgres_changes", { event: "*", schema: "public", table: "cases" }, () => void loadData(organization))
            .on("postgres_changes", { event: "*", schema: "public", table: "case_design_reviews" }, () => void loadData(organization))
            .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => void loadData(organization))
            .subscribe();
        const recover = () => void loadData(organization, true);
        window.addEventListener("dentaya-network-restored", recover);
        return () => {
            window.removeEventListener("dentaya-network-restored", recover);
            void supabase.removeChannel(channel);
        };
    }, [loadData, organization]);
    const metrics = useMemo(() => buildOperationsMetrics(cases, reviews, shipments, settings), [cases, reviews, shipments, settings]);
    const attention = useMemo(() => organization ? buildOperationsAttention(organization.org_type, cases, reviews, shipments, settings, new Date(), intlLocale()) : [], [organization, cases, reviews, shipments, settings, intlLocale]);
    const filteredAttention = useMemo(() => {
        const normalized = query.trim().toLocaleLowerCase(intlLocale());
        return attention.filter((item) => {
            if (filter === "critical" && item.tone !== "critical")
                return false;
            if (filter === "case" && item.kind !== "case")
                return false;
            if (filter === "shipment" && item.kind !== "shipment")
                return false;
            if (!normalized)
                return true;
            return `${uiText(item.title)} ${uiText(item.detail)} ${item.title} ${item.detail}`.toLocaleLowerCase(intlLocale()).includes(normalized);
        });
    }, [attention, filter, query, uiText, intlLocale]);
    const canManage = membership ? ["owner", "admin"].includes(membership.role) : false;
    async function saveCapacity() {
        if (!organization || !userId || !canManage || !capacityReady || refreshing || capacityLock.current)
            return;
        const capacity = Number(capacityDraft);
        const warning = Number(warningDraft);
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
            setMessage("Günlük kapasite 1 ile 500 arasında tam sayı olmalı.");
            return;
        }
        if (!Number.isInteger(warning) || warning < 40 || warning > 100) {
            setMessage("Kapasite uyarı eşiği %40 ile %100 arasında olmalı.");
            return;
        }
        if (!navigator.onLine) { setMessage(copy("Kapasite ayarı için bağlantı gerekli. Taslağınız korundu.")); return; }
        capacityLock.current = true;
        setSavingCapacity(true);
        setMessage("");
        try {
            const fields = { daily_case_capacity: capacity, warning_load_percent: warning,
                target_turnaround_hours: settings.target_turnaround_hours, updated_by: userId };
            const result = settingsVersion ? await supabase.from("organization_operations_settings").update(fields)
                .eq("organization_id", organization.id).eq("updated_at", settingsVersion).select("updated_at")
                : await supabase.from("organization_operations_settings").insert({ ...fields, organization_id: organization.id, created_by: userId }).select("updated_at");
            if (result.error?.code === "23505" || (!result.error && !result.data?.length)) {
                setMessage(copy("Kapasite ayarı başka bir oturumda değiştirildi veya işlem yetkiniz yok. Taslağınız korundu; güncel ayarı yeniden yükleyin.")); return;
            }
            if (result.error) throw result.error;
            setSettingsVersion(result.data?.[0]?.updated_at ?? null);
            capacityEdited.current = false;
            setSettings(current => ({ ...current, daily_case_capacity: capacity, warning_load_percent: warning }));
            setMessage("Operasyon kapasitesi güncellendi.");
        } catch (error) { setMessage(dentayaError(error, "Kapasite ayarı kaydedilemedi.")); }
        finally { capacityLock.current = false; setSavingCapacity(false); }
    }
    if (loading) return <LoadingExperience title="İş takibi"/>;
    return (<UiNode as="main" id="main-content" className="operations-workspace">
      <UiNode as="header" className="operations-bar">
        <UiNode as="div">
          <UiNode as="h1" className="operations-title">İş takibi</UiNode>
          <UiNode as="p" className="operations-organization"><UserText>{organization?.name ?? "DentAYA"}</UserText></UiNode>
        </UiNode>
        <UiNode as="div" className="operations-actions">
          <UiNode as="button" type="button" className="operations-command" onClick={() => { if (organization && (!capacityEdited.current || window.confirm(uiText(copy("Kaydedilmemiş kapasite ayarından vazgeçip güncel veriyi yüklemek istiyor musunuz?"))))) { capacityEdited.current = false; void loadData(organization, true); } }} disabled={refreshing || savingCapacity}>
            <DentayaIcon name="history" size={14}/>{refreshing ? "Yenileniyor…" : "Veriyi Yenile"}
          </UiNode>
        </UiNode>
      </UiNode>

      {message ? <UiNode as="div" role="status" className="operations-notice">{message}</UiNode> : null}

      <UiNode as="section" className="operations-metrics">
          <Metric label={uiText("Aktif Vaka")} value={metrics.activeCases} detail={`${metrics.urgentCases} öncelikli`}/>
          <Metric label="Termin Geçti" value={metrics.overdueCases} detail="aktif vakalar" tone={metrics.overdueCases ? "critical" : "normal"}/>
          <Metric label={uiText("Revizyon")} value={metrics.revisionCases} detail="CAD kuyruğu" tone={metrics.revisionCases ? "warning" : "normal"}/>
          <Metric label="Onay Bekliyor" value={metrics.approvalCases} detail="karar bekleyen"/>
          <Metric label="Üretim / QC" value={metrics.productionCases + metrics.qcCases} detail={`${metrics.qcCases} QC`}/>
          <Metric label="Aktif Teslimat" value={metrics.activeShipments} detail={`${metrics.lateShipments} gecikmiş`} tone={metrics.lateShipments ? "critical" : "normal"}/>
          <Metric label="Alım Bekliyor" value={metrics.pickupWaiting} detail="kurye akışı"/>
          <Metric label="Bugün Tamamlandı" value={metrics.deliveredToday} detail="teslim edilen vaka" tone="success"/>
      </UiNode>

      <UiNode as="section" className="operations-pipeline">
        <UiNode as="div" className="operations-panel-head">
          <UiNode as="div">
            <UiNode as="h2" className="operations-section-title">Vaka hangi aşamada?</UiNode>
          </UiNode>
          <Link href="/cases" className="operations-text-link">Tüm vakaları aç →</Link>
        </UiNode>
        <UiNode as="div" className="pipeline-grid">
          {[
            ["Yeni", metrics.newCases],
            ["Kabul", metrics.acceptedCases],
            ["Tasarım", metrics.designCases],
            ["Onay", metrics.approvalCases],
            ["Üretim", metrics.productionCases],
            ["QC", metrics.qcCases],
            ["Hazır", metrics.readyCases],
            ["Yolda", metrics.shippedCases],
        ].map(([label, value]) => (<UiNode data-dy-copy-stack as="div" key={label} className="operations-stage">
              <UiNode as="strong" className="operations-stage-count">{value}</UiNode>
              <UiNode as="span" className="operations-stage-label">{label}</UiNode>
            </UiNode>))}
        </UiNode>
      </UiNode>

      <UiNode as="div" className="operations-desk">
      <UiNode as="section" className="operations-queue">
        <UiNode as="div" className="operations-panel-head">
          <UiNode as="div">
            <UiNode as="h2" className="operations-section-title">Öncelik kuyruğu</UiNode>
          </UiNode>
          <UiNode as="div" className="operations-filter-wrap">
            <UiNode as="input" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Vaka / gönderi ara" placeholder="Vaka / gönderi ara" className="operations-search"/>
            <UiNode as="div" className="operations-filters">
              {(["all", "critical", "case", "shipment"] as ViewFilter[]).map((item) => (<UiNode as="button" key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)} className="operations-filter">
                  {item === "all" ? uiText("Tümü") : item === "critical" ? "Kritik" : item === "case" ? uiText("Vaka") : "Kurye"}
                </UiNode>))}
            </UiNode>
          </UiNode>
        </UiNode>

        {filteredAttention.length ? (<UiNode as="div" className="operations-attention-list">
            {filteredAttention.slice(0, 20).map((item) => <AttentionRow key={item.id} item={item}/>)}
          </UiNode>) : (<UiNode as="div" className="operations-notice">Bu filtrede bekleyen kritik iş yok.</UiNode>)}
      </UiNode>

      {organization?.org_type === "laboratory" ? (<UiNode as="section" id="capacity" className="operations-capacity">
          <UiNode as="div" className="operations-capacity-top">
            <UiNode as="div">
              <UiNode as="h2" className="operations-section-title">Lab kapasitesi</UiNode>
              <UiNode as="p" className="operations-capacity-load">{metrics.capacityLoad}/{settings.daily_case_capacity} aktif iş yükü</UiNode>
            </UiNode>
            <UiNode as="strong" className="operations-capacity-value" data-warning={metrics.capacityPercent >= settings.warning_load_percent}>
              %{metrics.capacityPercent}
            </UiNode>
          </UiNode>
          <UiNode as="progress" className="operations-capacity-meter" aria-label={uiText("Lab kapasitesi")} max={100} value={Math.min(100, metrics.capacityPercent)}/>
          {canManage ? (<UiNode as="div" className="capacity-controls">
              <UiNode as="label" className="operations-field">Günlük kapasite<UiNode as="input" value={capacityDraft} disabled={savingCapacity || !capacityReady} onChange={(event) => { capacityEdited.current = true; setCapacityDraft(event.target.value); }} inputMode="numeric" className="operations-input"/></UiNode>
              <UiNode as="label" className="operations-field">Uyarı eşiği %<UiNode as="input" value={warningDraft} disabled={savingCapacity || !capacityReady} onChange={(event) => { capacityEdited.current = true; setWarningDraft(event.target.value); }} inputMode="numeric" className="operations-input"/></UiNode>
              <UiNode as="button" type="button" onClick={() => void saveCapacity()} disabled={savingCapacity || !capacityReady} className="operations-primary">
                {savingCapacity ? uiText("Kaydediliyor…") : "Kapasiteyi Kaydet"}
              </UiNode>
            </UiNode>) : null}
        </UiNode>) : null}

      </UiNode>
      {canAccessWorkspaceRoute(workspace, "/ops-health") && <UiNode as="footer" className="operations-footer">
        <Link href="/ops-health" className="operations-command"><DentayaIcon name="shield" size={14}/>{uiText("Operasyon Sağlığı")}</Link>
      </UiNode>}
    </UiNode>);
}
function Metric({ label, value, detail, tone = "normal" }: {
    label: string;
    value: number;
    detail: string;
    tone?: "normal" | "critical" | "warning" | "success";
}) {
    const { t: uiText } = useTranslation();
    return (<UiNode as="article" className="operations-metric" data-tone={tone} title={uiText(detail)}>
      <UiNode as="span">{uiText(label)}</UiNode>
      <UiNode as="strong">{value}</UiNode>
    </UiNode>);
}

function AttentionRow({ item }: { item: OperationsAttention }) {
    return (<Link href={item.href} className="operations-attention-row" data-tone={item.tone}>
      <UiNode as="span" className="operations-signal" aria-hidden="true"/>
      <UiNode as="span" className="operations-attention-copy">
        <UiNode as="strong">{item.title}</UiNode>
        <UiNode as="span">{item.detail}</UiNode>
      </UiNode>
      <UiNode as="span" className="operations-text-link" aria-hidden="true">→</UiNode>
    </Link>);
}

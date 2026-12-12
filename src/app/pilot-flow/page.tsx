"use client";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState, } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import ValidationCenter from "./ValidationCenter";
import "../pilot-check/checks-desktop.css";
import "./validation-center.css";
import "./pilot-workbench.css";
import UserText from "@/lib/i18n/UserText";
type OrgType = "clinic" | "laboratory" | "courier";
type Organization = {
    id: string;
    name: string;
    org_type: OrgType;
};
type Membership = {
    organization_id: string;
    role: string;
};
type CaseRow = {
    id: string;
    case_number: string;
    title: string;
    status: string;
    priority: string;
    due_date: string | null;
    clinic_org_id: string;
    lab_org_id: string | null;
    updated_at: string;
};
type ScanRow = {
    id: string;
    scan_origin: "clinic" | "laboratory";
    scan_purpose: string;
};
type ReviewRow = {
    id: string;
    version_number: number;
    status: "pending" | "approved" | "revision_requested" | "superseded";
};
type DesignProject = {
    id: string;
    status: string;
    workflow_stage: string;
};
type QuoteRow = {
    amount: number;
    currency: string;
    status: string;
};
type FinanceRow = {
    patient_price: number;
    discount_amount: number;
    paid_amount: number;
    payment_status: string;
};
type ShipmentRow = {
    id: string;
    status: string;
    tracking_code: string | null;
};
type Stage = {
    id: string;
    title: string;
    description: string;
    complete: boolean;
    optional?: boolean;
    href: string;
};
type CaseSnapshot = {
    scans: ScanRow[];
    messageCount: number;
    design: DesignProject | null;
    reviews: ReviewRow[];
    quote: QuoteRow | null;
    finance: FinanceRow | null;
    shipments: ShipmentRow[];
    eventCount: number;
};
export default function PilotFlowPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [loadingCase, setLoadingCase] = useState(false);
    const [message, setMessage] = useState("");
    const [organization, setOrganization] = useState<Organization | null>(null);
    const [membership, setMembership] = useState<Membership | null>(null);
    const [cases, setCases] = useState<CaseRow[]>([]);
    const [caseId, setCaseId] = useState("");
    const [snapshot, setSnapshot] = useState<CaseSnapshot | null>(null);
    const [copied, setCopied] = useState(false);
    const selectedCase = useMemo(() => cases.find((item) => item.id === caseId) ?? null, [cases, caseId]);
    useEffect(() => {
        let active = true;
        async function boot() {
            const { data: auth } = await supabase.auth.getSession();
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: membershipData, error: membershipError, } = await getActiveMembership(user.id);
            if (membershipError ||
                !membershipData) {
                setMessage(dentayaError(membershipError, "Aktif kurum üyeliği bulunamadı."));
                setLoading(false);
                return;
            }
            const currentMembership = membershipData as Membership;
            const { data: orgData, error: orgError, } = await supabase
                .from("organizations")
                .select("id,name,org_type")
                .eq("id", currentMembership.organization_id)
                .maybeSingle();
            if (orgError ||
                !orgData) {
                setMessage(dentayaError(orgError, "Kurum bilgisi alınamadı."));
                setLoading(false);
                return;
            }
            const currentOrg = orgData as Organization;
            if (currentOrg.org_type ===
                "courier") {
                router.replace("/logistics");
                return;
            }
            if (!active)
                return;
            setMembership(currentMembership);
            setOrganization(currentOrg);
            await loadCases(currentOrg);
            if (active) {
                setLoading(false);
            }
        }
        void boot();
        return () => {
            active = false;
        };
        // Initial boot is tied to routing; loaders are local async commands, not reactive inputs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [router]);
    useEffect(() => {
        function recover() {
            if (organization) {
                void loadCases(organization);
                if (caseId) {
                    void loadSnapshot(caseId, organization);
                }
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
        // Reconnect should not refire because local loader function identities changed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        organization,
        caseId,
    ]);
    async function loadCases(org: Organization) {
        setMessage("");
        let query = supabase
            .from("cases")
            .select("id,case_number,title,status,priority,due_date,clinic_org_id,lab_org_id,updated_at")
            .order("updated_at", {
            ascending: false,
        })
            .limit(60);
        query =
            org.org_type ===
                "clinic"
                ? query.eq("clinic_org_id", org.id)
                : query.eq("lab_org_id", org.id);
        const { data, error, } = await query;
        if (error) {
            setMessage(dentayaError(error, "Pilot vakaları yüklenemedi."));
            return;
        }
        const rows = (data ??
            []) as CaseRow[];
        setCases(rows);
        if (rows.length > 0 &&
            !rows.some((item) => item.id === caseId)) {
            setCaseId(rows[0].id);
            await loadSnapshot(rows[0].id, org);
        }
    }
    async function loadSnapshot(selectedId: string, orgOverride?: Organization) {
        const org = orgOverride ??
            organization;
        if (!org)
            return;
        setLoadingCase(true);
        setMessage("");
        const [scansResult, messagesResult, designResult, reviewsResult, quoteResult, shipmentResult, eventResult,] = await Promise.all([
            supabase
                .from("scan_sessions")
                .select("id,scan_origin,scan_purpose")
                .eq("case_id", selectedId),
            supabase
                .from("case_messages")
                .select("id", {
                count: "exact",
                head: true,
            })
                .eq("case_id", selectedId),
            supabase
                .from("design_projects")
                .select("id,status,workflow_stage")
                .eq("case_id", selectedId)
                .maybeSingle(),
            supabase
                .from("case_design_reviews")
                .select("id,version_number,status")
                .eq("case_id", selectedId)
                .order("version_number", {
                ascending: false,
            }),
            supabase
                .from("lab_case_quotes")
                .select("amount,currency,status")
                .eq("case_id", selectedId)
                .maybeSingle(),
            supabase
                .from("shipments")
                .select("id,status,tracking_code")
                .eq("case_id", selectedId)
                .order("updated_at", {
                ascending: false,
            }),
            supabase
                .from("case_events")
                .select("id", {
                count: "exact",
                head: true,
            })
                .eq("case_id", selectedId),
        ]);
        const errors = [
            scansResult.error,
            messagesResult.error,
            designResult.error,
            reviewsResult.error,
            quoteResult.error,
            shipmentResult.error,
            eventResult.error,
        ].filter(Boolean);
        if (errors.length) {
            setMessage(dentayaError(errors[0], "Vaka pilot verileri tam olarak yüklenemedi."));
        }
        let finance: FinanceRow | null = null;
        if (org.org_type ===
            "clinic") {
            const { data, error, } = await supabase
                .from("clinic_case_finance")
                .select("patient_price,discount_amount,paid_amount,payment_status")
                .eq("case_id", selectedId)
                .maybeSingle();
            if (error) {
                setMessage(dentayaError(error, "Klinik fiyat kaydı okunamadı."));
            }
            finance =
                (data ??
                    null) as FinanceRow | null;
        }
        setSnapshot({
            scans: (scansResult.data ??
                []) as ScanRow[],
            messageCount: messagesResult.count ??
                0,
            design: (designResult.data ??
                null) as DesignProject | null,
            reviews: (reviewsResult.data ??
                []) as ReviewRow[],
            quote: (quoteResult.data ??
                null) as QuoteRow | null,
            finance,
            shipments: (shipmentResult.data ??
                []) as ShipmentRow[],
            eventCount: eventResult.count ??
                0,
        });
        setLoadingCase(false);
    }
    function selectCase(nextId: string) {
        setCaseId(nextId);
        if (organization) {
            void loadSnapshot(nextId, organization);
        }
    }
    const latestReview = snapshot?.reviews[0] ??
        null;
    const latestShipment = snapshot?.shipments[0] ??
        null;
    const stages = useMemo<Stage[]>(() => {
        if (!selectedCase ||
            !snapshot ||
            !organization) {
            return [];
        }
        const clinicalScan = snapshot.scans.some((scan) => scan.scan_origin ===
            "clinic");
        const labScan = snapshot.scans.some((scan) => scan.scan_origin ===
            "laboratory");
        const hasReview = snapshot.reviews.length >
            0;
        const approved = snapshot.reviews.some((review) => review.status ===
            "approved");
        const hasShipment = snapshot.shipments.length >
            0;
        const delivered = snapshot.shipments.some((shipment) => shipment.status ===
            "delivered") ||
            selectedCase.status ===
                "delivered";
        const base = [
            {
                id: "case",
                title: "Vaka oluşturuldu",
                description: "Klinik ve laboratuvar aynı vaka kaydında bağlı.",
                complete: true,
                href: `/cases/${selectedCase.id}`,
            },
            {
                id: "scan",
                title: "Dijital tarama",
                description: organization.org_type ===
                    "clinic"
                    ? clinicalScan
                        ? "Klinik kaynaklı tarama vakaya bağlı."
                        : "Klinik taraması henüz vakaya bağlanmamış."
                    : labScan
                        ? "Laboratuvar taraması vakaya bağlı."
                        : clinicalScan
                            ? "Klinik taraması mevcut; lab taraması henüz eklenmemiş."
                            : "Vakada henüz tarama kaydı yok.",
                complete: organization.org_type ===
                    "clinic"
                    ? clinicalScan
                    : labScan ||
                        clinicalScan,
                href: `/cases/${selectedCase.id}?tab=scans`,
            },
            {
                id: "message",
                title: "Hekim ↔ Teknisyen iletişimi",
                description: snapshot.messageCount >
                    0
                    ? `${snapshot.messageCount} vaka mesajı kaydedildi.`
                    : "Pilot senaryoda en az bir teknik mesaj gönder.",
                complete: snapshot.messageCount >
                    0,
                href: `/cases/${selectedCase.id}?tab=messages`,
            },
            {
                id: "cad",
                title: "CAD projesi",
                description: snapshot.design
                    ? `${designStatusLabel(snapshot.design.status)} · ${workflowLabel(snapshot.design.workflow_stage)}`
                    : "DentAYA Design projesi henüz oluşturulmamış.",
                complete: Boolean(snapshot.design),
                href: `/design?case=${selectedCase.id}`,
            },
            {
                id: "review",
                title: "Klinik tasarım kararı",
                description: latestReview
                    ? `v${latestReview.version_number} · ${reviewStatusLabel(latestReview.status)}`
                    : "Henüz kliniğe gönderilmiş CAD sürümü yok.",
                complete: hasReview &&
                    (approved ||
                        latestReview?.status ===
                            "revision_requested"),
                href: `/cases/${selectedCase.id}?tab=cad`,
            },
            {
                id: "quote",
                title: "Laboratuvar fiyatı",
                description: snapshot.quote
                    ? `${money(snapshot.quote.amount, snapshot.quote.currency, intlLocale())} · ${quoteStatusLabel(snapshot.quote.status)}`
                    : "Laboratuvar fiyatı henüz oluşturulmamış.",
                complete: Boolean(snapshot.quote),
                href: `/cases/${selectedCase.id}?tab=finance`,
            },
        ] satisfies Stage[];
        if (organization.org_type ===
            "clinic") {
            base.push({
                id: "patient-finance",
                title: "Klinik hasta fiyatı",
                description: snapshot.finance
                    ? `Net ${money(snapshot.finance.patient_price -
                        snapshot.finance.discount_amount, "TRY", intlLocale())} · ${paymentStatusLabel(snapshot.finance.payment_status)}`
                    : "Hasta fiyatı lab maliyetinden ayrı kaydedilmemiş.",
                complete: Boolean(snapshot.finance),
                href: `/cases/${selectedCase.id}?tab=finance`,
            });
        }
        base.push({
            id: "shipment",
            title: "Kurye / teslimat",
            description: latestShipment
                ? `${shipmentStatusLabel(latestShipment.status)}${latestShipment.tracking_code ? ` · ${latestShipment.tracking_code}` : ""}`
                : "Henüz vaka için gönderi oluşturulmamış.",
            complete: hasShipment,
            href: `/cases/${selectedCase.id}?tab=delivery`,
        }, {
            id: "delivered",
            title: "Uçtan uca tamamlandı",
            description: delivered
                ? "Vaka teslimat aşamasını tamamlamış."
                : "Pilot senaryoyu teslim edildi aşamasına kadar ilerlet.",
            complete: delivered,
            href: `/cases/${selectedCase.id}?tab=history`,
        });
        return base;
    }, [
        intlLocale,
        selectedCase,
        snapshot,
        organization,
        latestReview,
        latestShipment,
    ]);
    const completedCount = stages.filter((stage) => stage.complete).length;
    const score = stages.length
        ? Math.round(completedCount /
            stages.length *
            100)
        : 0;
    const issues = useMemo(() => {
        if (!selectedCase ||
            !snapshot) {
            return [];
        }
        const result: string[] = [];
        const approved = snapshot.reviews.some((review) => review.status ===
            "approved");
        if ([
            "production",
            "qc",
            "ready",
            "shipped",
            "delivered",
        ].includes(selectedCase.status) &&
            !approved) {
            result.push("Vaka üretim veya sonrası aşamada fakat onaylanmış tasarım sürümü görünmüyor.");
        }
        if (selectedCase.status ===
            "approval" &&
            !snapshot.reviews.some((review) => review.status ===
                "pending")) {
            result.push("Vaka klinik onayı aşamasında fakat bekleyen tasarım incelemesi bulunmuyor.");
        }
        if (snapshot.shipments.some((shipment) => shipment.status ===
            "delivered") &&
            selectedCase.status !==
                "delivered") {
            result.push("Kurye kaydı teslim edildi fakat vaka durumu henüz teslim edildi değil.");
        }
        if (snapshot.quote?.status ===
            "sent" &&
            snapshot.quote.amount <=
                0) {
            result.push("Gönderilmiş laboratuvar fiyatı pozitif değil.");
        }
        if (organization?.org_type ===
            "clinic" &&
            snapshot.finance) {
            const net = snapshot.finance.patient_price -
                snapshot.finance.discount_amount;
            if (snapshot.finance.paid_amount >
                net) {
                result.push("Tahsil edilen tutar net hasta fiyatını aşıyor.");
            }
        }
        return result;
    }, [
        selectedCase,
        snapshot,
        organization?.org_type,
    ]);
    const nextStage = stages.find((stage) => !stage.complete) ?? null;
    async function copyReport() {
        if (!selectedCase ||
            !organization ||
            !membership) {
            return;
        }
        const report = [
            "DentAYA Pilot Raporu",
            `Kurum: ${organization.name} (${organization.org_type})`,
            `Rol: ${membership.role}`,
            `Vaka: ${selectedCase.case_number} · ${selectedCase.title}`,
            `Durum: ${caseStatusLabel(selectedCase.status)}`,
            `Akış: ${completedCount}/${stages.length} · %${score}`,
            `Taramalar: ${snapshot?.scans.length ?? 0}`,
            `Mesajlar: ${snapshot?.messageCount ?? 0}`,
            `CAD: ${snapshot?.design ? "var" : "yok"}`,
            `Review: ${latestReview ? reviewStatusLabel(latestReview.status) : "yok"}`,
            `Lab fiyatı: ${snapshot?.quote ? quoteStatusLabel(snapshot.quote.status) : "yok"}`,
            `Gönderi: ${latestShipment ? shipmentStatusLabel(latestShipment.status) : "yok"}`,
            `Tutarlılık: ${issues.length ? issues.join(" | ") : "sorun görünmüyor"}`,
        ].join("\n");
        try {
            await navigator.clipboard.writeText(report);
            setCopied(true);
            setTimeout(() => setCopied(false), 2200);
        }
        catch {
            setMessage("Pilot raporu panoya kopyalanamadı.");
        }
    }
    if (loading) return <LoadingExperience title="Pilot akışı hazırlanıyor…"/>;
    return <UiNode as="main" className="dentaya-checks pilot-workbench">
        <ConnectionStatus />
        <UiNode as="header" className="checks-header">
            <UiNode as="h1">Pilot Akış Merkezi</UiNode>
            <UiNode as="div" className="checks-actions">
                <Link href="/pilot-check">Sistem Kontrolü</Link>
                <UiNode as="button" type="button" disabled={!selectedCase} onClick={() => void copyReport()}>{copied ? "Rapor Kopyalandı" : "Pilot Raporunu Kopyala"}</UiNode>
                {selectedCase && <Link href={`/cases/${selectedCase.id}`}>Vaka Merkezini Aç</Link>}
            </UiNode>
        </UiNode>
        {message && <UiNode as="p" role="status" className="pilot-notice">{message}</UiNode>}
        {!cases.length
            ? <UiNode as="p" className="pilot-notice"><UiNode as="span">Pilot için vaka yok</UiNode> · <Link href={organization?.org_type === "clinic" ? "/patients" : "/cases"}>{organization?.org_type === "clinic" ? "Hasta / Vaka Başlat" : "Vakalara Git"}</Link></UiNode>
            : <UiNode as="section" className="pilot-document checks-pane">
                <UiNode as="div" className="pilot-document-bar">
                    <UiNode as="label">Pilot vakası
                        <UiNode as="select" value={caseId} onChange={event => selectCase(event.target.value)}>
                            {cases.map(item => <UiNode as="option" key={item.id} value={item.id}>{item.case_number} · <UserText>{item.title}</UserText></UiNode>)}
                        </UiNode>
                    </UiNode>
                    {selectedCase && <UiNode as="span">{caseStatusLabel(selectedCase.status)} · {priorityLabel(selectedCase.priority)} · {formatDateTime(selectedCase.updated_at, intlLocale())}</UiNode>}
                    <UiNode as="label" className="pilot-progress">Pilot akış ilerlemesi
                        <UiNode as="progress" max={Math.max(stages.length, 1)} value={completedCount}/>
                        <UiNode as="span">{completedCount}/{stages.length}</UiNode>
                    </UiNode>
                </UiNode>
                <UiNode as="div" className="pilot-register">
                    <UiNode as="div" className="checks-table-scroll">
                        <UiNode as="table" className="checks-table pilot-stage-table" aria-busy={loadingCase}>
                            <UiNode as="caption">Uçtan uca akış</UiNode>
                            <UiNode as="thead"><UiNode as="tr">
                                <UiNode as="th" scope="col">Adım</UiNode>
                                <UiNode as="th" scope="col">Durum</UiNode>
                                <UiNode as="th" scope="col">Kısayollar</UiNode>
                            </UiNode></UiNode>
                            <UiNode as="tbody">{stages.map(stage => <UiNode as="tr" key={stage.id} className="pilot-stage" data-next={stage.id === nextStage?.id}>
                                <UiNode as="th" scope="row"><UiNode as="strong">{stage.title}</UiNode><UiNode as="span">{stage.description}</UiNode></UiNode>
                                <UiNode as="td" className="checks-outcome" data-status={stage.complete ? "pass" : "warn"}>{stage.complete ? "Tamamlandı" : uiText("BEKLİYOR")}</UiNode>
                                <UiNode as="td"><Link href={stage.href} className="pilot-stage-action">{uiText("Git")}</Link></UiNode>
                            </UiNode>)}</UiNode>
                        </UiNode>
                    </UiNode>
                    <UiNode as="aside" className="pilot-inspector">
                        <UiNode as="section">
                            <UiNode as="h2">Sonraki adım</UiNode>
                            {loadingCase
                                ? <UiNode as="p" role="status">Vaka okunuyor…</UiNode>
                                : nextStage
                                    ? <UiNode as="div" className="pilot-next-action"><UiNode as="strong">{nextStage.title}</UiNode><Link href={nextStage.href} className="checks-button">Bu Adıma Git</Link></UiNode>
                                    : <UiNode as="p">Pilot akış tamamlandı</UiNode>}
                        </UiNode>
                        <UiNode as="section">
                            <UiNode as="h2">Tutarlılık kontrolü</UiNode>
                            {issues.length ? <UiNode as="ul">{issues.map((issue, index) => <UiNode as="li" key={`${issue}-${index}`}>{issue}</UiNode>)}</UiNode>
                                : <UiNode as="p">{loadingCase ? "Vaka okunuyor…" : "Tutarsızlık görünmüyor"}</UiNode>}
                        </UiNode>
                        <UiNode as="section">
                            <UiNode as="h2">Vaka bilgileri</UiNode>
                            <UiNode as="dl" className="pilot-metrics">
                                <Metric label="Tarama" value={snapshot ? String(snapshot.scans.length) : "—"}/>
                                <Metric label="Vaka mesajı" value={snapshot ? String(snapshot.messageCount) : "—"}/>
                                <Metric label="Vaka event" value={snapshot ? String(snapshot.eventCount) : "—"}/>
                                <Metric label="CAD" value={snapshot ? snapshot.design ? "Var" : "Yok" : "—"}/>
                                <Metric label="Review" value={latestReview ? `v${latestReview.version_number}` : snapshot ? "Yok" : "—"}/>
                                <Metric label="Gönderi" value={snapshot ? String(snapshot.shipments.length) : "—"}/>
                            </UiNode>
                        </UiNode>
                        {organization?.org_type === "laboratory" && <UiNode as="section"><UiNode as="h2">Klinik fiyat gizliliği</UiNode><UiNode as="p">Laboratuvar hastaya verilen klinik fiyatını göremez.</UiNode></UiNode>}
                    </UiNode>
                </UiNode>
            </UiNode>}
        {organization && membership && <ValidationCenter organizationId={organization.id} role={membership.role} caseId={selectedCase?.id}/>}
    </UiNode>;
}
function Metric({ label, value }: { label: string; value: string }) {
    const { t: uiText } = useTranslation();
    return <><UiNode as="dt">{uiText(label)}</UiNode><UiNode as="dd">{value}</UiNode></>;
}
function caseStatusLabel(value: string) {
    return ({
        new: "Yeni",
        accepted: "Kabul Edildi",
        design: "Tasarım",
        approval: "Klinik Onayı",
        production: "Üretim",
        qc: "Kalite Kontrol",
        ready: "Teslimata Hazır",
        shipped: "Yolda",
        delivered: "Teslim Edildi",
        cancelled: "İptal",
    } as Record<string, string>)[value] ?? value;
}
function priorityLabel(value: string) {
    return ({
        low: "Düşük",
        normal: "Normal",
        high: "Yüksek",
        urgent: "Acil",
    } as Record<string, string>)[value] ?? value;
}
function reviewStatusLabel(value: string) {
    return ({
        pending: "Klinik kararı bekliyor",
        approved: "Onaylandı",
        revision_requested: "Revizyon istendi",
        superseded: "Eski sürüm",
    } as Record<string, string>)[value] ?? value;
}
function designStatusLabel(value: string) {
    return ({
        draft: "Taslak",
        working: "Çalışılıyor",
        ready_for_review: "İncelemeye Hazır",
        revision: "Revizyon",
        approved: "Onaylandı",
        archived: "Arşiv",
    } as Record<string, string>)[value] ?? value;
}
function workflowLabel(value: string) {
    return ({
        scan: "Tarama",
        margin: "Marjin",
        design: "Anatomi",
        contacts: "Temas",
        thickness: "Kalınlık",
        review: "İnceleme",
        approved: "Onay",
    } as Record<string, string>)[value] ?? value;
}
function quoteStatusLabel(value: string) {
    return ({
        draft: "Taslak",
        sent: "Kliniğe Gönderildi",
        accepted: "Kabul Edildi",
        rejected: "Reddedildi",
    } as Record<string, string>)[value] ?? value;
}
function paymentStatusLabel(value: string) {
    return ({
        quote: "Teklif",
        pending: "Bekliyor",
        partial: "Kısmi",
        paid: "Ödendi",
        cancelled: "İptal",
    } as Record<string, string>)[value] ?? value;
}
function shipmentStatusLabel(value: string) {
    return ({
        created: "Oluşturuldu",
        pickup_requested: "Alım Bekliyor",
        picked_up: "Teslim Alındı",
        in_transit: "Yolda",
        delivered: "Teslim Edildi",
        cancelled: "İptal",
    } as Record<string, string>)[value] ?? value;
}
function money(value: number, currency: string, localeTag: string = "tr-TR") {
    try {
        return new Intl.NumberFormat(localeTag, {
            style: "currency",
            currency: currency || "TRY",
            maximumFractionDigits: 0,
        }).format(value);
    }
    catch {
        return `${value} ${currency}`;
    }
}
function formatDateTime(value: string, localeTag: string = "tr-TR") {
    return new Intl.DateTimeFormat(localeTag, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date(value));
}

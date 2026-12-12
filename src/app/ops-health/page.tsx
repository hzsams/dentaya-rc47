"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import { DENTAYA_RELEASE } from "@/lib/release";
import UserText from "@/lib/i18n/UserText";
import DentayaIcon from "@/app/DentayaIcon";
import "./event-log.css";
type Severity = "info" | "warning" | "error" | "critical";
type OperationalEvent = {
    id: string;
    event_type: string;
    severity: Severity;
    source: string;
    message: string;
    error_code: string | null;
    route: string | null;
    details: Record<string, unknown>;
    created_at: string;
};
type Membership = {
    organization_id: string;
    role: string;
};
const severityLabels: Record<Severity, string> = {
    info: "Bilgi",
    warning: "Uyarı",
    error: "Hata",
    critical: "Kritik",
};
export default function OpsHealthPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [observedAt, setObservedAt] = useState(0);
    const [events, setEvents] = useState<OperationalEvent[]>([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState("");
    const [filter, setFilter] = useState<"all" | Severity>("all");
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
                const { data: membership, error: membershipError } = await getActiveMembership(user.id);
                if (membershipError)
                    throw membershipError;
                const current = membership as Membership | null;
                if (!current || !["owner", "admin"].includes(current.role)) {
                    if (active)
                        setMessage("Operasyon sağlığı ekranı yalnız kurum sahibi ve yöneticilere açıktır.");
                    return;
                }
                const { data, error } = await supabase
                    .from("operational_events")
                    .select("id,event_type,severity,source,message,error_code,route,details,created_at")
                    .eq("organization_id", current.organization_id)
                    .order("created_at", { ascending: false })
                    .limit(200);
                if (error)
                    throw error;
                if (active) {
                    setEvents((data ?? []) as OperationalEvent[]);
                    setObservedAt(Date.now());
                }
            }
            catch (error) {
                if (active)
                    setMessage(dentayaError(error, "Operasyon kayıtları alınamadı."));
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
    }, [router]);
    const last24h = useMemo(() => {
        const cutoff = observedAt - 24 * 60 * 60 * 1000;
        return events.filter((event) => new Date(event.created_at).getTime() >= cutoff);
    }, [events, observedAt]);
    const visible = useMemo(() => (filter === "all" ? events : events.filter((event) => event.severity === filter)), [events, filter]);
    const stats = useMemo(() => ({
        total: last24h.length,
        critical: last24h.filter((event) => event.severity === "critical").length,
        errors: last24h.filter((event) => event.severity === "error").length,
        network: last24h.filter((event) => event.event_type === "network_recovered").length,
    }), [last24h]);
    return (<UiNode as="main" className="ops-event-log">
      <UiNode as="header" className="ops-event-header">
        <UiNode as="h1">{uiText("Operasyon Sağlığı")}</UiNode>
        <UiNode as="div" className="ops-event-actions">
          <Link href="/pilot-check" className="ops-event-command"><DentayaIcon name="shield" size={14}/>Sistem Kontrolü</Link>
          <UiNode as="small" translateChildren={false}>DentAYA {DENTAYA_RELEASE.version}</UiNode>
        </UiNode>
      </UiNode>

      <UiNode as="dl" className="ops-event-totals">
        <EventCount label="Son 24 saat" value={stats.total}/>
        <EventCount label="Kritik" value={stats.critical}/>
        <EventCount label="Hata" value={stats.errors}/>
        <EventCount label="Ağ geri dönüşü" value={stats.network}/>
      </UiNode>

      <UiNode as="section" aria-labelledby="ops-events-heading">
        <UiNode as="div" className="ops-event-toolbar">
          <UiNode as="h2" id="ops-events-heading">Olay akışı</UiNode>
          <UiNode as="div" className="ops-event-filter">
            {(["all", "critical", "error", "warning", "info"] as const).map(item => (
              <UiNode as="button" key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                {item === "all" ? uiText("Tümü") : severityLabels[item]}
              </UiNode>
            ))}
          </UiNode>
        </UiNode>

        {loading && <UiNode as="p" role="status" className="ops-event-message">Kayıtlar yükleniyor…</UiNode>}
        {!loading && message && <UiNode as="p" role="status" className="ops-event-message">{message}</UiNode>}
        {!loading && !message && visible.length === 0 && <UiNode as="p" className="ops-event-message">Bu filtrede operasyon olayı yok.</UiNode>}

        {visible.length > 0 && <UiNode as="div" className="ops-event-table-scroll">
          <UiNode as="table" className="ops-event-table">
            <UiNode as="thead"><UiNode as="tr">
              <UiNode as="th" scope="col">Tarih</UiNode>
              <UiNode as="th" scope="col">Bulgu önem derecesi</UiNode>
              <UiNode as="th" scope="col">Ayrıntılar</UiNode>
              <UiNode as="th" scope="col">Kaynak</UiNode>
              <UiNode as="th" scope="col">Rota</UiNode>
              <UiNode as="th" scope="col">Kod</UiNode>
            </UiNode></UiNode>
            <UiNode as="tbody">{visible.map(event => <UiNode as="tr" key={event.id}>
              <UiNode as="td"><UiNode as="time" dateTime={event.created_at}>{new Date(event.created_at).toLocaleString(intlLocale())}</UiNode></UiNode>
              <UiNode as="td"><UiNode as="span" className="ops-event-severity" data-severity={event.severity}>{severityLabels[event.severity]}</UiNode></UiNode>
              <UiNode as="td" className="ops-event-detail"><UiNode as="strong"><UserText>{event.event_type}</UserText></UiNode><UiNode as="span"><UserText>{event.message}</UserText></UiNode></UiNode>
              <UiNode as="td"><UserText>{event.source}</UserText></UiNode>
              <UiNode as="td"><UserText>{event.route ?? "—"}</UserText></UiNode>
              <UiNode as="td"><UserText>{event.error_code ?? "—"}</UserText></UiNode>
            </UiNode>)}</UiNode>
          </UiNode>
        </UiNode>}
      </UiNode>
    </UiNode>);
}

function EventCount({ label, value }: { label: string; value: number }) {
    return <UiNode as="div">
      <UiNode as="dt">{label}</UiNode>
      <UiNode as="dd">{value}</UiNode>
    </UiNode>;
}

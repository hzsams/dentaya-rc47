"use client";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState } from "react";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useRouter } from "next/navigation";
import type { RealtimeChannel, } from "@supabase/supabase-js";
import { getActiveMembership } from "@/lib/workspace-membership";
import { dentayaError } from "@/lib/dentaya-errors";
import { categoryEnabled, DEFAULT_NOTIFICATION_PREFERENCES, loadNotificationPreferences, type NotificationPreferences } from "@/lib/notification-preferences";
import { supabase } from "@/lib/supabase";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import "./notification-inbox.css";
type Category = "case" | "design" | "finance" | "delivery" | "message" | "system";
type NotificationRow = {
    id: string;
    organization_id: string;
    title: string;
    body: string | null;
    severity: "info" | "success" | "warning" | "critical";
    is_read: boolean;
    entity_type: string | null;
    entity_id: string | null;
    category: Category;
    action_path: string | null;
    created_at: string;
};
type Org = {
    id: string;
    name: string;
    org_type: string;
};
const FILTERS: Array<{
    id: "all" | "unread" | Category;
    label: string;
}> = [
    {
        id: "all",
        label: "Tümü",
    },
    {
        id: "unread",
        label: "Okunmamış",
    },
    {
        id: "case",
        label: "Vaka",
    },
    {
        id: "design",
        label: "CAD",
    },
    {
        id: "finance",
        label: "Fiyat",
    },
    {
        id: "delivery",
        label: "Kurye",
    },
    {
        id: "message",
        label: "Mesaj",
    },
    {
        id: "system",
        label: "Sistem",
    },
];
export default function NotificationsPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [org, setOrg] = useState<Org | null>(null);
    const [notifications, setNotifications,] = useState<NotificationRow[]>([]);
    const [filter, setFilter,] = useState<"all" | "unread" | Category>("all");
    const [loading, setLoading] = useState(true);
    const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
    const [message, setMessage] = useState("");
    useEffect(() => {
        let active = true;
        let channel: RealtimeChannel | null = null;
        async function boot() {
            const { data: auth } = await supabase.auth
                .getSession();
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const loadedPreferences = await loadNotificationPreferences(user.id);
            if (active) {
                setPreferences(loadedPreferences);
            }
            const { data: membership, } = await getActiveMembership(user.id);
            if (!membership) {
                setMessage("Aktif kurum bulunamadı.");
                setLoading(false);
                return;
            }
            const { data: orgData, } = await supabase
                .from("organizations")
                .select("id,name,org_type")
                .eq("id", membership.organization_id)
                .maybeSingle();
            if (!orgData) {
                setMessage("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            const current = orgData as Org;
            if (!active)
                return;
            setOrg(current);
            await load(current.id);
            if (!active)
                return;
            channel =
                supabase
                    .channel(`notification-page-${current.id}`)
                    .on("postgres_changes", {
                    event: "*",
                    schema: "public",
                    table: "notifications",
                    filter: `organization_id=eq.${current.id}`,
                }, () => {
                    void load(current.id);
                })
                    .subscribe();
            setLoading(false);
        }
        void boot();
        return () => {
            active = false;
            if (channel) {
                void supabase
                    .removeChannel(channel);
            }
        };
    }, [router]);
    async function load(organizationId: string) {
        const { data, error, } = await supabase
            .from("notifications")
            .select("id,organization_id,title,body,severity,is_read,entity_type,entity_id,category,action_path,created_at")
            .eq("organization_id", organizationId)
            .order("created_at", {
            ascending: false,
        })
            .limit(100);
        if (error) {
            setMessage(dentayaError(error, "Bildirimler yüklenemedi."));
            return;
        }
        setNotifications((data ??
            []) as NotificationRow[]);
    }
    useEffect(() => {
        function recover() {
            if (org) {
                void load(org.id);
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
    }, [org]);
    async function markOne(item: NotificationRow) {
        if (!item.is_read) {
            await supabase
                .from("notifications")
                .update({
                is_read: true,
            })
                .eq("id", item.id);
            setNotifications((current) => current.map((entry) => entry.id ===
                item.id
                ? {
                    ...entry,
                    is_read: true,
                }
                : entry));
        }
        router.push(actionPath(item));
    }
    async function markAll() {
        if (!org)
            return;
        await supabase
            .from("notifications")
            .update({
            is_read: true,
        })
            .eq("organization_id", org.id)
            .eq("is_read", false);
        setNotifications((current) => current.map((item) => ({
            ...item,
            is_read: true,
        })));
    }
    useEffect(() => {
        function onPreferences(event: Event) {
            const detail = (event as CustomEvent<NotificationPreferences>).detail;
            if (detail) {
                setPreferences(detail);
            }
        }
        window.addEventListener("dentaya-notification-preferences-change", onPreferences);
        return () => window.removeEventListener("dentaya-notification-preferences-change", onPreferences);
    }, []);
    const filtered = useMemo(() => notifications.filter((item) => {
        if (!categoryEnabled(preferences, item.category)) {
            return false;
        }
        if (filter ===
            "all") {
            return true;
        }
        if (filter ===
            "unread") {
            return !item.is_read;
        }
        return (item.category ===
            filter);
    }), [
        filter,
        notifications,
        preferences,
    ]);
    const unread = notifications.filter((item) => !item.is_read &&
        categoryEnabled(preferences, item.category)).length;
    if (loading) return <LoadingExperience title="Bildirim Merkezi hazırlanıyor…"/>;
    return (<UiNode as="main" className="notification-inbox">
      <ConnectionStatus />
      <UiNode as="header" className="notification-inbox-bar">
        <UiNode as="h1">{uiText("Bildirim Merkezi")}</UiNode>
        <UiNode as="div" className="notification-inbox-commands">
          <UiNode as="span" className="notification-unread-total">{unread} {uiText("Okunmamış")}</UiNode>
          {unread > 0 && <UiNode as="button" type="button" onClick={() => void markAll()}>Tümünü Okundu Yap</UiNode>}
        </UiNode>
      </UiNode>

      {message && <UiNode as="p" role="status" className="notification-inbox-notice">{message}</UiNode>}
      <UiNode as="div" className="notification-mailbox">
        <UiNode as="aside" className="notification-folders" aria-label="Bildirimler">
          {FILTERS.map(item => <UiNode as="button" key={item.id} type="button" aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}>
            {item.label}
            {item.id === "unread" && <UiNode as="span">{unread}</UiNode>}
          </UiNode>)}
        </UiNode>

        <UiNode as="section" className="notification-list" aria-labelledby="notification-list-heading">
          <UiNode as="div" className="notification-list-head">
            <UiNode as="h2" id="notification-list-heading">{FILTERS.find(item => item.id === filter)?.label}</UiNode>
            <UiNode as="span">{filtered.length.toLocaleString(intlLocale())}</UiNode>
          </UiNode>
          {filtered.length ? <UiNode as="ul">
            {filtered.map(item => <UiNode as="li" key={item.id}>
              <UiNode as="button" type="button" className="notification-card" onClick={() => void markOne(item)}
                data-unread={!item.is_read} data-severity={item.severity}>
                <UiNode as="span" aria-hidden="true" className="notification-signal"/>
                <UiNode as="span" className="notification-subject">
                  <UiNode as="strong"><UserText>{item.title}</UserText></UiNode>
                  {item.body && <UiNode as="span" className="notification-summary"><UserText>{item.body}</UserText></UiNode>}
                </UiNode>
                <UiNode as="span" className="notification-inbox-category">{categoryLabel(item.category)}</UiNode>
                <UiNode as="time" className="notification-card-time" dateTime={item.created_at}>{formatDateTime(item.created_at, intlLocale())}</UiNode>
                <UiNode as="span" aria-hidden="true" className="notification-open">→</UiNode>
              </UiNode>
            </UiNode>)}
          </UiNode> : <UiNode as="p" className="notification-inbox-notice">Bu filtrede bildirim yok</UiNode>}
        </UiNode>
      </UiNode>
    </UiNode>);
}
function actionPath(item: NotificationRow) {
    if (item.action_path) {
        return item.action_path;
    }
    if (item.entity_type ===
        "case" &&
        item.entity_id) {
        return `/cases/${item.entity_id}`;
    }
    if (item.entity_type ===
        "conversation") {
        return "/messages";
    }
    return "/";
}
function categoryLabel(value: Category) {
    return ({
        case: "Vaka",
        design: "CAD",
        finance: "Fiyat",
        delivery: "Kurye",
        message: "Mesaj",
        system: "Sistem",
    } as Record<Category, string>)[value];
}
function formatDateTime(value: string, localeTag: string = "tr-TR") {
    return new Intl.DateTimeFormat(localeTag, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date(value));
}

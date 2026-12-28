"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getActiveMembership, isOrganizationId, type Workspace } from "@/lib/workspace-membership";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useWorkspaceSession } from '@/app/WorkspaceSession';
import AcademicReplies from './AcademicReplies';
import CourierShipmentNotes from './CourierShipmentNotes';
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { requestIdentity, type RequestIdentity } from "@/lib/workflow-safety";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import "./messages.css";
type Org = {
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
};
type Conversation = {
    id: string;
    clinic_org_id: string;
    lab_org_id: string;
    status: "active" | "archived";
    last_message_at: string;
    clinic_last_read_at: string | null;
    lab_last_read_at: string | null;
    created_at: string;
};
type Message = {
    id: string;
    conversation_id: string;
    sender_user_id: string | null;
    sender_org_id: string;
    sender_name: string | null;
    sender_role: string | null;
    body: string;
    context_case_id: string | null;
    demo_mode: boolean;
    created_at: string;
};
type CaseContext = {
    id: string;
    case_number: string;
    title: string;
    status: string;
    patient_reference: string;
};
const TEMPLATES = [
    "Tarama güncellendi, kontrol edebilir misiniz?",
    "Tasarım kliniğin incelemesine hazır olduğunda haber verebilir misiniz?",
    "Renk ve materyal bilgisini teyit edelim.",
    "Termin durumunu paylaşabilir misiniz?",
    "Revizyon notunu vaka üzerinden ilettim.",
];
export default function MessagesPage() {
    const { workspace } = useWorkspaceSession();
    if (workspace?.type === 'courier') {
        return <CourierShipmentNotes key={`${workspace.id}:${workspace.userId}:${workspace.role}`} workspace={workspace}/>;
    }
    if (!workspace) return null;
    const key = [workspace.id, workspace.userId, workspace.role].join("/");
    if (workspace.type === "academic") return <AcademicReplies key={key} workspace={workspace}/>;
    return <OrganizationMessages key={key} workspace={workspace}/>;
}
function OrganizationMessages({workspace}: {workspace: Workspace}) {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const router = useRouter();
    const participant = workspace.type === "clinic" ? "clinic_org_id" : "lab_org_id";
    const conversationSequence = useRef({value:0});
    const historyRef = useRef<HTMLDivElement | null>(null);
    const sendLock = useRef(false);
    const messageRequestIds = useRef<Record<string, RequestIdentity>>({});
    const messageLoadSequence = useRef(0);
    const caseLoadSequence = useRef(0);
    const [loading, setLoading] = useState(true);
    const [userId, setUserId] = useState("");
    const [userName, setUserName] = useState("");
    const [userRole, setUserRole] = useState("");
    const [org, setOrg] = useState<Org | null>(null);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [orgMap, setOrgMap] = useState<Map<string, Org>>(new Map());
    const [selectedId, setSelectedId] = useState("");
    const [messagePage, setMessagePage] = useState<{ id: string; rows: Message[]; hasOlder: boolean }>({ id: "", rows: [], hasOlder: false });
    const [casePage, setCasePage] = useState<{ id: string; rows: CaseContext[] }>({ id: "", rows: [] });
    const [drafts, setDrafts] = useState<Record<string, { body: string; caseId: string }>>({});
    const [threadLoading, setThreadLoading] = useState(false);
    const threadReady = !threadLoading && messagePage.id === selectedId && casePage.id === selectedId;
    const messages = messagePage.id === selectedId ? messagePage.rows : [];
    const cases = useMemo(() => casePage.id === selectedId ? casePage.rows : [], [casePage, selectedId]);
    const draft = drafts[selectedId]?.body ?? "";
    const contextCaseId = drafts[selectedId]?.caseId ?? "";
    function setDraft(body: string) { setDrafts(current => ({ ...current, [selectedId]: { body, caseId: current[selectedId]?.caseId ?? "" } })); }
    function setContextCaseId(caseId: string) { setDrafts(current => ({ ...current, [selectedId]: { body: current[selectedId]?.body ?? "", caseId } })); }
    const [search, setSearch] = useState("");
    const [sending, setSending] = useState(false);
    const [notice, setNotice] = useState("");
    useUnsavedChanges(Object.values(drafts).some(item => !!item.body.trim()), locale);
    const loadConversations = useCallback(async () => {
        const sequence = ++conversationSequence.current.value;
        const fields = "id,clinic_org_id,lab_org_id,status,last_message_at,clinic_last_read_at,lab_last_read_at,created_at";
        const query = () => supabase.from("organization_conversations").select(fields).eq(participant, workspace.id);
        const { data, error } = await query().order("last_message_at", { ascending: false }).limit(120);
        if (sequence !== conversationSequence.current.value) return;
        if (error) {
            setNotice(dentayaError(error));
            return;
        }
        const rows = ((data ?? []) as Conversation[]).filter(row => row[participant] === workspace.id);
        // An older directory thread may be outside the first page. Never resolve a
        // deep link by picking an unrelated participant or the first recent thread.
        const requested = new URLSearchParams(window.location.search).get("conversation");
        if (isOrganizationId(requested) && !rows.some(row => row.id === requested)) {
            const lookup = await query().eq("id", requested).maybeSingle();
            if (sequence !== conversationSequence.current.value) return;
            if (!lookup.error && lookup.data?.id === requested && lookup.data[participant] === workspace.id)
                rows.unshift(lookup.data as Conversation);
        }
        const ids = [...new Set(rows.flatMap(x => [x.clinic_org_id, x.lab_org_id]))];
        const { data: orgRows } = ids.length
            ? await supabase.from("organizations").select("id,name,org_type").in("id", ids)
            : { data: [] };
        if (sequence !== conversationSequence.current.value) return;
        setOrgMap(new Map(((orgRows ?? []) as Org[]).map(x => [x.id, x])));
        setConversations(rows);
        setSelectedId(currentId => {
            if (rows.some(x => x.id === currentId)) return currentId;
            if (requested) return rows.some(x => x.id === requested) ? requested : "";
            return rows[0]?.id ?? "";
        });
    }, [participant, workspace.id]);
    useEffect(() => {
        let active = true;
        const sequence = conversationSequence.current;
        let channel: RealtimeChannel | null = null;
        async function init() {
            const { data: auth } = await supabase.auth.getSession();
            const user = auth.session?.user;
            if (!user || user.id !== workspace.userId) {
                router.replace("/workspace");
                return;
            }
            setUserId(user.id);
            const [{ data: membership, error: membershipError }, { data: profile }] = await Promise.all([
                getActiveMembership(user.id),
                supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
            ]);
            if (membershipError || membership?.organization_id !== workspace.id) {
                setNotice(dentayaError(membershipError, "Aktif kurum bulunamadı."));
                setLoading(false);
                return;
            }
            setUserRole(membership.role ?? "member");
            setUserName(profile?.full_name || user.email?.split("@")[0] || "DentAYA User");
            const { data: orgData, error: orgError } = await supabase.from("organizations").select("id,name,org_type").eq("id", membership.organization_id).maybeSingle();
            if (orgError || !orgData) {
                setNotice(dentayaError(orgError, "Kurum bilgisi alınamadı."));
                setLoading(false);
                return;
            }
            const current = orgData as Org;
            if (current.id !== workspace.id || current.org_type !== workspace.type) {
                setLoading(false);
                return;
            }
            if (!active)
                return;
            setOrg(current);
            await loadConversations();
            if (!active) return;
            channel = supabase.channel(`org-conversations-mvp-${current.id}`)
                .on("postgres_changes", { event: "*", schema: "public", table: "organization_conversations", filter: participant + "=eq." + workspace.id }, () => void loadConversations())
                .subscribe();
            setLoading(false);
        }
        void init();
        return () => { active = false; sequence.value++; if (channel)
            void supabase.removeChannel(channel); };
    }, [router, loadConversations, participant, workspace.id, workspace.type, workspace.userId]);
    useEffect(() => {
        if (!selectedId || !org)
            return;
        // Capture narrowed values once. `org` is React state and can become
        // nullable again from TypeScript's point of view inside async/realtime
        // closures, even after the guard above.
        const conversationId = selectedId;
        const currentOrg: Org = org;
        let active = true;
        let channel: RealtimeChannel | null = null;
        async function run() {
            const [loaded] = await Promise.all([
                loadMessages(conversationId),
                loadCasesForConversation(conversationId, currentOrg),
            ]);
            if (!active)
                return;
            if (loaded) void markRead(conversationId, currentOrg);
            channel = supabase
                .channel(`org-messages-mvp-${conversationId}`)
                .on("postgres_changes", {
                event: "INSERT",
                schema: "public",
                table: "organization_messages",
                filter: `conversation_id=eq.${conversationId}`,
            }, payload => {
                if (!active) return;
                const row = payload.new as Message;
                if (row.conversation_id !== conversationId) return;
                setMessagePage(current => current.id !== conversationId || current.rows.some(x => x.id === row.id)
                    ? current
                    : { ...current, rows: [...current.rows, row].sort(messageOrder) });
                void markRead(conversationId, currentOrg);
            })
                .subscribe();
        }
        void run();
        return () => {
            active = false;
            if (channel)
                void supabase.removeChannel(channel);
        };
        // Conversation loaders intentionally read the current conversation snapshot without making read receipts resubscribe.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedId, org]);
    useEffect(() => {
        function recover() {
            if (!org)
                return;
            void loadConversations();
            if (selectedId) {
                void loadMessages(selectedId);
                void loadCasesForConversation(selectedId, org);
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
        // Reconnect reloads the active thread; loader identities are not lifecycle inputs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [org, selectedId]);
    const newestMessageId = messages[messages.length - 1]?.id;
    useEffect(() => {
        const history = historyRef.current;
        if (history) history.scrollTo({ top: history.scrollHeight, behavior: "auto" });
    }, [newestMessageId]);
    async function loadMessages(id: string, older = false) {
        const sequence = ++messageLoadSequence.current;
        setThreadLoading(true);
        try {
            let query = supabase.from("organization_messages")
                .select("id,conversation_id,sender_user_id,sender_org_id,sender_name,sender_role,body,context_case_id,demo_mode,created_at")
                .eq("conversation_id", id).order("created_at", { ascending: false }).order("id", { ascending: false });
            const oldest = older && messagePage.id === id ? messagePage.rows[0] : null;
            if (oldest) query = query.or(`created_at.lt.${oldest.created_at},and(created_at.eq.${oldest.created_at},id.lt.${oldest.id})`);
            const { data, error } = await query.limit(100);
            if (sequence !== messageLoadSequence.current) return false;
            if (error) { setNotice(dentayaError(error)); return false; }
            const rows = ((data ?? []) as Message[]).reverse();
            setMessagePage(current => ({ id, rows: older && current.id === id ? [...rows, ...current.rows.filter(row => !rows.some(item => item.id === row.id))] : rows, hasOlder: rows.length === 100 }));
            return true;
        } catch (error) {
            if (sequence === messageLoadSequence.current) setNotice(dentayaError(error));
            return false;
        } finally {
            if (sequence === messageLoadSequence.current) setThreadLoading(false);
        }
    }
    async function loadCasesForConversation(id: string, current: Org) {
        const sequence = ++caseLoadSequence.current;
        const c = conversations.find(x => x.id === id);
        if (!c) { setCasePage({ id, rows: [] }); return; }
        let query = supabase.from("cases").select("id,case_number,title,status,patient_reference").order("updated_at", { ascending: false });
        query = current.org_type === "clinic"
            ? query.eq("clinic_org_id", current.id).eq("lab_org_id", c.lab_org_id)
            : query.eq("lab_org_id", current.id).eq("clinic_org_id", c.clinic_org_id);
        try {
            const { data, error } = await query.limit(250);
            if (sequence !== caseLoadSequence.current) return;
            if (error) { setNotice(dentayaError(error)); return; }
            setCasePage({ id, rows: (data ?? []) as CaseContext[] });
        } catch (error) {
            if (sequence === caseLoadSequence.current) setNotice(dentayaError(error));
        }
    }
    async function markRead(id: string, current: Org) {
        const field = current.org_type === "clinic" ? "clinic_last_read_at" : current.org_type === "laboratory" ? "lab_last_read_at" : null;
        if (!field)
            return;
        const now = new Date().toISOString();
        const { data, error } = await supabase.from("organization_conversations").update({ [field]: now }).eq("id", id).eq(participant, current.id).select("id");
        if (error || !data?.length) return;
        setConversations(list => list.map(x => x.id === id ? { ...x, [field]: now } : x));
    }
    async function send() {
        const body = draft.trim();
        const conversationId = selectedId;
        const conversation = conversations.find(item => item.id === conversationId);
        if (!body || !conversationId || !org || !userId || sendLock.current || !threadReady) return;
        if (!conversation || conversation[participant] !== org.id || conversation.status !== "active") { setNotice(copy("Arşivlenmiş sohbetlere mesaj gönderilemez.")); return; }
        if (body.length > 4000) { setNotice("Mesaj 4000 karakterden uzun olamaz."); return; }
        if (contextCaseId && !cases.some(item => item.id === contextCaseId)) { setNotice(copy("İlgili vaka bu sohbete ait değil veya artık erişilebilir değil. Vakayı yeniden seçin.")); return; }
        if (typeof navigator !== "undefined" && !navigator.onLine) { setNotice("İnternet bağlantısı yok. Mesajı göndermeden önce bağlantının gelmesini bekle."); return; }
        sendLock.current = true;
        const identity = requestIdentity(messageRequestIds.current[conversationId] ?? null, { conversationId, body, caseId: contextCaseId });
        messageRequestIds.current[conversationId] = identity;
        setSending(true);
        setNotice("");
        try {
            const result = await supabase.from("organization_messages").insert({
                conversation_id: conversationId, sender_user_id: userId, sender_org_id: org.id,
                sender_name: userName || org.name, sender_role: userRole || null, body,
                context_case_id: contextCaseId || null, demo_mode: false, client_request_id: identity.id,
            }).select("id,conversation_id,sender_user_id,sender_org_id,sender_name,sender_role,body,context_case_id,demo_mode,created_at").single();
            let row = result.data as Message | null;
            if (result.error?.code === "23505") {
                const existing = await supabase.from("organization_messages")
                    .select("id,conversation_id,sender_user_id,sender_org_id,sender_name,sender_role,body,context_case_id,demo_mode,created_at")
                    .eq("conversation_id", conversationId).eq("sender_org_id", org.id).eq("client_request_id", identity.id).maybeSingle();
                if (existing.error || !existing.data) throw existing.error ?? result.error;
                row = existing.data as Message;
            } else if (result.error) throw result.error;
            if (!row) throw new Error(copy("Mesaj kaydı doğrulanamadı. Taslağınız korundu; tekrar deneyin."));
            const sent = row;
            delete messageRequestIds.current[conversationId];
            setMessagePage(current => current.id !== conversationId || current.rows.some(item => item.id === sent.id) ? current : { ...current, rows: [...current.rows, sent].sort(messageOrder) });
            setDrafts(current => current[conversationId]?.body.trim() === body && current[conversationId]?.caseId === contextCaseId
                ? { ...current, [conversationId]: { body: "", caseId: contextCaseId } } : current);
            void loadConversations();
        } catch (error) {
            setNotice(dentayaError(error, "Mesaj gönderilemedi."));
        } finally {
            setSending(false);
            sendLock.current = false;
        }
    }
    const selected = conversations.find(x => x.id === selectedId) ?? null;
    const counterpart = (c: Conversation) => orgMap.get(org?.id === c.clinic_org_id ? c.lab_org_id : c.clinic_org_id);
    const selectedCounterpart = selected ? counterpart(selected) : null;
    const unread = (c: Conversation) => {
        if (!org)
            return false;
        const read = org.org_type === "clinic" ? c.clinic_last_read_at : c.lab_last_read_at;
        return !read || new Date(c.last_message_at).getTime() > new Date(read).getTime();
    };
    const filtered = useMemo(() => {
        const q = search.trim().toLocaleLowerCase("tr-TR");
        if (!q)
            return conversations;
        return conversations.filter(c => {
            const otherOrgId = org?.id === c.clinic_org_id ? c.lab_org_id : c.clinic_org_id;
            return (orgMap.get(otherOrgId)?.name ?? "").toLocaleLowerCase("tr-TR").includes(q);
        });
    }, [conversations, search, orgMap, org?.id]);
    const caseMap = useMemo(() => new Map(cases.map(c => [c.id, c])), [cases]);
    const unreadCount = conversations.filter(unread).length;
    if (loading) return <LoadingExperience title="Mesajlar yükleniyor…"/>;
    const canCompose = selected?.status === "active";
    return <UiNode as="main" className="messages-page">
        <ConnectionStatus />
        <UiNode as="header" className="message-page-header">
            <UiNode as="h1">{uiText("Mesajlar")}</UiNode>
            <UiNode as="div" className="message-page-actions">
                {org?.org_type === "clinic" && <Link href="/labs">Laboratuvarlar</Link>}
                <Link href="/cases">{uiText("Vakalar")}</Link>
            </UiNode>
        </UiNode>
        {notice && <UiNode as="p" className="message-notice" role="alert">{notice}</UiNode>}
        <UiNode as="section" className="message-shell">
            <UiNode as="aside" className="thread-list" aria-label="Sohbetler">
                <UiNode as="div" className="message-list-tools">
                    <UiNode as="label" htmlFor="dentaya-message-search">Kurum ara…</UiNode>
                    <UiNode as="input" id="dentaya-message-search" type="search" value={search} onChange={e => setSearch(e.target.value)}/>
                </UiNode>
                <UiNode as="div" className="message-thread-heading"><UiNode as="strong">Sohbetler</UiNode><UiNode as="span">{uiText("Okunmamış")}: {unreadCount}</UiNode></UiNode>
                <UiNode as="div" className="message-thread-stack">
                    {filtered.map(c => {
                        const cp = counterpart(c);
                        return <UiNode as="button" key={c.id} type="button" className="thread-row" aria-pressed={c.id === selectedId}
                            data-unread={unread(c)} onClick={() => setSelectedId(c.id)}>
                            <UiNode as="strong"><UserText>{cp?.name ?? uiText("Kurum")}</UserText></UiNode>
                            <UiNode as="span">{cp?.org_type === "laboratory" ? uiText("Laboratuvar") : uiText("Klinik")}</UiNode>
                            <UiNode as="time" dateTime={c.last_message_at}>{fmt(c.last_message_at, intlLocale())}</UiNode>
                        </UiNode>;
                    })}
                    {!filtered.length && <UiNode as="p" className="message-empty">{search.trim() ? "Kurum bulunamadı." : "Henüz kurum sohbeti yok."}</UiNode>}
                </UiNode>
            </UiNode>
            <UiNode as="section" className="chat-panel">
                {selected && org ? <>
                    <UiNode as="div" className="message-thread-toolbar">
                        <UiNode as="div" className="message-thread-title">
                            <UiNode as="h2"><UserText>{selectedCounterpart?.name ?? uiText("Kurum")}</UserText></UiNode>
                            {!canCompose && <UiNode as="span" className="channel-state">{copy("Arşivlenmiş sohbet · salt okunur")}</UiNode>}
                        </UiNode>
                        <UiNode as="label" className="context-bar">İlgili vaka
                            <UiNode as="select" value={contextCaseId} disabled={!canCompose} onChange={e => setContextCaseId(e.target.value)}>
                                <UiNode as="option" value="">Genel konuşma</UiNode>
                                {cases.map(c => <UiNode as="option" key={c.id} value={c.id}>{c.case_number} · <UserText>{c.patient_reference}</UserText> · <UserText>{c.title}</UserText></UiNode>)}
                            </UiNode>
                        </UiNode>
                    </UiNode>
                    <UiNode as="div" ref={historyRef} className="message-history" role="region" aria-label={uiText("Mesajlar")} aria-busy={threadLoading} tabIndex={0}>
                        {messagePage.id === selectedId && messagePage.hasOlder && <UiNode as="button" className="message-load-older" type="button" disabled={threadLoading} onClick={() => void loadMessages(selectedId, true)}>{copy("Önceki mesajları yükle")}</UiNode>}
                        {threadLoading && !messages.length && <UiNode as="p" role="status" className="message-empty">Mesajlar yükleniyor…</UiNode>}
                        {messages.map(m => {
                            const mine = m.sender_org_id === org.id;
                            const ctx = m.context_case_id ? caseMap.get(m.context_case_id) : null;
                            return <UiNode as="article" key={m.id} className="message-bubble" data-sent={mine}>
                                <UiNode as="header" className="message-entry-meta">
                                    <UiNode as="strong">{mine ? "Siz" : <UserText>{m.sender_name ?? uiText("Kullanıcı")}</UserText>}</UiNode>
                                    <UiNode as="span">{roleLabel(m.sender_role)}</UiNode>
                                    <UiNode as="time" dateTime={m.created_at}>{fmt(m.created_at, intlLocale())}</UiNode>
                                </UiNode>
                                {ctx && <Link href={`/cases/${ctx.id}`} className="message-case-link">{ctx.case_number} · <UserText>{ctx.title}</UserText></Link>}
                                <UiNode as="div" className="message-entry-body"><UserText>{m.body}</UserText></UiNode>
                            </UiNode>;
                        })}
                        {!threadLoading && !messages.length && <UiNode as="p" className="message-empty">{canCompose ? "İlk mesajı gönder." : "Henüz mesaj yok"}</UiNode>}
                    </UiNode>
                    <UiNode as="div" className="message-compose-tools">
                        <UiNode as="select" aria-label="Kısayollar" value="" disabled={!canCompose} onChange={e => { if (e.currentTarget.value) setDraft(e.currentTarget.value); }}>
                            <UiNode as="option" value="">Kısayollar</UiNode>
                            {TEMPLATES.map(t => <UiNode as="option" key={t} value={t}>{t}</UiNode>)}
                        </UiNode>
                        <UiNode as="span">{draft.length} / 4000</UiNode>
                    </UiNode>
                    <UiNode as="div" className="message-composer">
                        <UiNode as="textarea" aria-label="Mesaj" maxLength={4000} disabled={!canCompose} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                                e.preventDefault();
                                void send();
                            }
                        }} placeholder="Mesaj yaz… Enter ile gönder, Shift+Enter ile yeni satır aç."/>
                        <UiNode as="button" className="message-send" type="button" disabled={sending || !threadReady || !draft.trim() || !canCompose} onClick={() => void send()}>{sending ? "Gönderiliyor…" : uiText("Gönder")}</UiNode>
                    </UiNode>
                </> : <UiNode as="p" className="message-empty">{conversations.length ? "Bir sohbet seç" : "Klinik ve laboratuvar aynı vakaya bağlandığında mesajlaşma kanalı burada görünür. Teknik konuşmaları mümkün olduğunda vaka üzerinden sürdür."}</UiNode>}
            </UiNode>
        </UiNode>
    </UiNode>;
}
function messageOrder(a: Message, b: Message) { return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id); }
function roleLabel(role: string | null) {
    if (!role)
        return "Ekip üyesi";
    return {
        dentist: "Diş Hekimi",
        doctor: "Diş Hekimi",
        technician: "Diş Teknisyeni",
        assistant: "Klinik Asistanı",
        owner: "Yönetici",
        admin: "Yönetici"
    }[role] ?? "Ekip üyesi";
}
function fmt(v: string, localeTag: string = "tr-TR") { try {
    return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(v));
}
catch {
    return v;
} }

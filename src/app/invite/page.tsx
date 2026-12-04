"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import UiNode from "@/lib/i18n/UiNode";
import { getLocale, useTranslation } from '@/lib/i18n';
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "@/lib/i18n/UiLink";
import type { User } from "@supabase/supabase-js";
import ConnectionStatus from "@/app/ConnectionStatus";
import { dy, useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { readPendingTeamInvite, rememberPendingTeamInvite, teamInviteToken } from "@/lib/team-invite";
import { rememberOrganization } from "@/lib/workspace-membership";
type AcceptResult = {
    organization_id: string;
    organization_name: string;
    role: string;
    already_accepted: boolean;
};
export default function InvitePage() {
    const { t: uiText, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const [booting, setBooting] = useState(true);
    const [user, setUser] = useState<User | null>(null);
    const currentUserId = useRef<string | null>(null);
    const [token, setToken] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [accepted, setAccepted] = useState<AcceptResult | null>(null);
    const [tokenInput, setTokenInput] = useState("");
    const acceptLock = useRef(false);
    useEffect(() => {
        let active = true;
        async function boot() {
            const raw = new URLSearchParams(window.location.search).get("token")?.trim() ?? "";
            const value = raw ? teamInviteToken(raw) : readPendingTeamInvite();
            if (raw && !value) setMessage(workflowText(getLocale(), "Davet bağlantısı geçersiz. Yöneticinizden yeni bir davet kodu isteyin."));
            setToken(value ?? "");
            if (raw && rememberPendingTeamInvite(value)) {
                const url = new URL(window.location.href);
                url.searchParams.delete("token");
                window.history.replaceState(window.history.state, "", url);
            }
            try {
                const { data, error } = await supabase.auth.getSession();
                if (!active) return;
                if (error) setMessage(dentayaError(error));
                currentUserId.current = data.session?.user.id ?? null;
                setUser(data.session?.user ?? null);
            } catch (error) { if (active) setMessage(dentayaError(error)); }
            finally { if (active) setBooting(false); }
        }
        void boot();
        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
            if (!active) return;
            const next = session?.user.id ?? null;
            if (currentUserId.current !== next) setAccepted(null);
            currentUserId.current = next;
            setUser(session?.user ?? null);
        });
        return () => {
            active = false;
            listener.subscription.unsubscribe();
        };
    }, []);
    function openToken() {
        const value = teamInviteToken(tokenInput);
        if (!value) { setMessage(copy("48 karakterlik davet kodunu veya tam davet bağlantısını yapıştırın.")); return; }
        setToken(value);
        setMessage("");
        rememberPendingTeamInvite(value);
    }
    async function acceptInvite() {
        if (!user || !token || acceptLock.current)
            return;
        acceptLock.current = true;
        setBusy(true);
        setMessage("");
        try {
        const { data, error } = await supabase.rpc("dentaya_accept_team_invite", { p_token: token });
        if (error || !data) {
            setMessage(acceptError(error));
            return;
        }
        if (currentUserId.current !== user.id) return;
        setAccepted(data as AcceptResult);
        rememberPendingTeamInvite(null);
        } catch (error) { setMessage(acceptError(error)); }
        finally { acceptLock.current = false; setBusy(false); }
    }
    function acceptError(error: unknown) {
        const raw = error && typeof error === "object" && "message" in error ? String(error.message) : "";
        if (/confirmed email address/i.test(raw)) return copy("Davet için önce hesap e-posta adresini doğrula.");
        if (/membership is inactive/i.test(raw)) return copy("Kurum üyeliğin etkin değil. Kurum yöneticine başvur.");
        if (/invite is invalid or expired|invite has already been used/i.test(raw)) return copy("Davet bağlantısı geçersiz. Yöneticinizden yeni bir davet kodu isteyin.");
        if (/invite email does not match/i.test(raw)) return uiText("Bu davet başka bir e-posta adresi için oluşturulmuş. Davet edilen e-postayla giriş yap.");
        return dentayaError(error, "Ekip daveti kabul edilemedi.");
    }
    if (booting)
        return <UiNode as="main" style={ui.center}>Davet kontrol ediliyor…</UiNode>;
    return <UiNode as="main" style={ui.page}>
    <ConnectionStatus />
    <UiNode as="section" style={ui.card}>
      <UiNode as="p" style={ui.eyebrow}>DENTAYA EKİP DAVETİ</UiNode>

      {accepted ? <>
        <UiNode as="h1" style={ui.title}>Ekibe katıldın</UiNode>
        <UiNode as="p" style={ui.text}>
          <UiNode as="strong">{accepted.organization_name}</UiNode>{" çalışma alanına "}
          <UiNode as="strong">{roleLabel(accepted.role)}</UiNode>{" rolüyle erişimin açıldı."}
        </UiNode>
        <UiNode as="button" type="button" onClick={() => {
          if (!user) return;
          const selected = rememberOrganization(user.id, accepted.organization_id);
          window.location.replace(selected ? "/workspace-entry" : "/workspace-entry?choose=1");
        }} style={ui.primaryButton}>
          Çalışma Alanını Aç
        </UiNode>
      </> : !token ? <>
        <UiNode as="h1" style={ui.title}>{copy("Davet koduyla ekibe katıl")}</UiNode>
        <UiNode as="p" style={ui.text}>{copy("Kurum yöneticinizin paylaştığı davet kodunu veya bağlantısını bu cihazdaki DentAYA’ya yapıştırın.")}</UiNode>
        <UiNode as="label" style={ui.text}>{copy("Davet kodu veya bağlantısı")}<UiNode as="input" autoComplete="off" maxLength={2048} value={tokenInput} onChange={event => setTokenInput(event.target.value)} style={{ width: "100%", minHeight: 44, padding: 10, background: dy.input, color: dy.text, border: `1px solid ${dy.border}`, borderRadius: 10 }}/></UiNode>
        {message && <UiNode as="div" role="alert" style={ui.notice}>{message}</UiNode>}
        <UiNode as="button" type="button" disabled={!tokenInput.trim()} onClick={openToken} style={ui.primaryButton}>Daveti Aç</UiNode>
        <Link href="/workspace-entry" style={ui.secondaryLink} onClick={() => rememberPendingTeamInvite(null)}>{uiText("Ana Sayfa")}</Link>
      </> : !user ? <>
        <UiNode as="h1" style={ui.title}>Önce giriş yap</UiNode>
        <UiNode as="p" style={ui.text} translateChildren={false}>{copy("Davetin gönderildiği e-posta adresiyle giriş yap. DentAYA bu pencerede davet ekranına geri dönecek.")}</UiNode>
        <Link href="/login" style={ui.primaryLink}>Giriş / Hesap Oluştur</Link>
        <Link href="/workspace-entry" style={ui.secondaryLink} onClick={() => rememberPendingTeamInvite(null)}>Vazgeç</Link>
      </> : <>
        <UiNode as="h1" style={ui.title}>Ekip davetini kabul et</UiNode>
        <UiNode as="p" style={ui.text}>
          Bu bağlantı e-posta adresine özel ve tek kullanımlıktır. Kabul ettiğinde hesabın davet eden kurumun çalışma alanına bağlanır.
        </UiNode>

        {message && <UiNode as="div" style={ui.notice}>{message}</UiNode>}

        <UiNode as="button" type="button" disabled={busy} onClick={() => void acceptInvite()} style={ui.primaryButton}>
          {busy ? "Davet Kontrol Ediliyor…" : "Daveti Kabul Et"}
        </UiNode>
        <Link href="/workspace-entry" style={ui.secondaryLink} onClick={() => rememberPendingTeamInvite(null)}>Vazgeç</Link>
      </>}
    </UiNode>
  </UiNode>;
}
function roleLabel(role: string) {
    return ({ owner: "Kurum Sahibi", admin: "Yönetici", dentist: "Diş Hekimi", assistant: "Klinik Asistanı",
        technician: "Diş Teknisyeni", courier: "Kurye", viewer: "Salt Okunur" } as Record<string, string>)[role] ?? role;
}
const ui: Record<string, CSSProperties> = {
    page: { minHeight: "100vh", display: "grid", placeItems: "center", padding: 22, background: dy.bg, color: dy.text, fontFamily: "Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" },
    center: { minHeight: "100vh", display: "grid", placeItems: "center", background: dy.bg, color: dy.muted },
    card: { width: "min(620px,100%)", minHeight: 360, padding: "clamp(22px,5vw,42px)", display: "grid", alignContent: "center", gap: 11, border: `1px solid ${dy.border}`, borderRadius: 18, background: dy.surface, boxShadow: `0 24px 70px ${dy.shadow}` },
    eyebrow: { margin: 0, color: dy.accent, fontSize: 12, fontWeight: 900, letterSpacing: ".14em" },
    title: { margin: 0, fontSize: "clamp(34px,6vw,52px)", letterSpacing: "-.045em" },
    text: { margin: 0, color: dy.muted, lineHeight: 1.65 },
    notice: { padding: 11, border: `1px solid ${dy.border}`, borderRadius: 9, background: dy.surface2, color: dy.muted, fontSize: 13 },
    primaryButton: { minHeight: 44, padding: "0 14px", border: 0, borderRadius: 10, background: dy.accent, color: dy.accentContrast, fontSize: 14, fontWeight: 900, cursor: "pointer" },
    primaryLink: { minHeight: 44, display: "grid", placeItems: "center", padding: "0 14px", borderRadius: 10, background: dy.accent, color: dy.accentContrast, textDecoration: "none", fontSize: 14, fontWeight: 900 },
    secondaryLink: { minHeight: 42, display: "grid", placeItems: "center", padding: "0 14px", border: `1px solid ${dy.border}`, borderRadius: 10, background: dy.surface2, color: dy.text, textDecoration: "none", fontSize: 13, fontWeight: 850 },
};

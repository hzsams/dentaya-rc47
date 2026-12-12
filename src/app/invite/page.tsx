"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import UiNode from "@/lib/i18n/UiNode";
import { getLocale, useTranslation } from '@/lib/i18n';
import { useEffect, useRef, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import type { User } from "@supabase/supabase-js";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { readPendingTeamInvite, rememberPendingTeamInvite, teamInviteToken } from "@/lib/team-invite";
import { rememberOrganization } from "@/lib/workspace-membership";
import { BrandLogo } from "@/app/BrandLogo";
import "@/app/auth-workspace.css";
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
    return <UiNode as="main" className="dy-workspace-access auth-workspace-access">
      <ConnectionStatus />
      <UiNode as="section" className="auth-window" aria-labelledby="auth-invite-title">
        <UiNode as="header" className="auth-window-header"><BrandLogo width={118} height={25}/></UiNode>
        <UiNode as="div" className="auth-dialog-body" aria-busy={booting || busy}>
          {booting ? <UiNode as="h1" id="auth-invite-title" role="status">Davet kontrol ediliyor…</UiNode> : accepted ? <>
            <UiNode as="h1" id="auth-invite-title">Ekibe katıldın</UiNode>
            <UiNode as="p">
              <UiNode as="strong">{accepted.organization_name}</UiNode>{" çalışma alanına "}
              <UiNode as="strong">{roleLabel(accepted.role)}</UiNode>{" rolüyle erişimin açıldı."}
            </UiNode>
            <UiNode as="div" className="auth-dialog-actions">
              <UiNode as="button" type="button" className="auth-submit" onClick={() => {
                if (!user) return;
                const selected = rememberOrganization(user.id, accepted.organization_id);
                window.location.replace(selected ? "/workspace-entry" : "/workspace-entry?choose=1");
              }}>Çalışma Alanını Aç</UiNode>
            </UiNode>
          </> : !token ? <>
            <UiNode as="h1" id="auth-invite-title">{copy("Davet koduyla ekibe katıl")}</UiNode>
            <UiNode as="form" onSubmit={event => { event.preventDefault(); openToken(); }}>
              <UiNode as="label" className="auth-invite-input">
                {copy("Davet kodu veya bağlantısı")}
                <UiNode as="input" className="auth-input" autoComplete="off" maxLength={2048} value={tokenInput} onChange={event => setTokenInput(event.target.value)}/>
              </UiNode>
              {message && <UiNode as="p" role="alert" className="auth-feedback auth-feedback--error">{message}</UiNode>}
              <UiNode as="div" className="auth-dialog-actions">
                <Link href="/workspace-entry" className="auth-neutral" onClick={() => rememberPendingTeamInvite(null)}>{uiText("Vazgeç")}</Link>
                <UiNode as="button" type="submit" className="auth-submit" disabled={!tokenInput.trim()}>Daveti Aç</UiNode>
              </UiNode>
            </UiNode>
          </> : <>
            <UiNode as="h1" id="auth-invite-title">{user ? uiText("Ekip davetini kabul et") : uiText("Önce giriş yap")}</UiNode>
            {user ? <UiNode as="p">Bu bağlantı e-posta adresine özel ve tek kullanımlıktır. Kabul ettiğinde hesabın davet eden kurumun çalışma alanına bağlanır.</UiNode>
              : <UiNode as="p" translateChildren={false}>{copy("Davetin gönderildiği e-posta adresiyle giriş yap. DentAYA bu pencerede davet ekranına geri dönecek.")}</UiNode>}
            {message && <UiNode as="p" role="alert" className="auth-feedback auth-feedback--error">{message}</UiNode>}
            <UiNode as="div" className="auth-dialog-actions">
              <Link href="/workspace-entry" className="auth-neutral" onClick={() => rememberPendingTeamInvite(null)}>Vazgeç</Link>
              {user
                ? <UiNode as="button" type="button" disabled={busy} className="auth-submit" onClick={() => void acceptInvite()}>{busy ? "Davet Kontrol Ediliyor…" : "Daveti Kabul Et"}</UiNode>
                : <Link href="/login" className="auth-submit">Giriş / Hesap Oluştur</Link>}
            </UiNode>
          </>}
        </UiNode>
      </UiNode>
    </UiNode>;
}
function roleLabel(role: string) {
    return ({ owner: "Kurum Sahibi", admin: "Yönetici", dentist: "Diş Hekimi", assistant: "Klinik Asistanı",
        technician: "Diş Teknisyeni", courier: "Kurye", viewer: "Salt Okunur" } as Record<string, string>)[role] ?? role;
}

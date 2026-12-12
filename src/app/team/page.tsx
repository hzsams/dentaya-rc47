"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import { workspaceText } from "@/lib/i18n/workspace-rc64";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import type { WorkspaceType } from "../../../electron/workspace-policy.cjs";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { dentayaError, isValidEmail } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import DentayaIcon from "@/app/DentayaIcon";
import "./team-directory.css";
type TeamMember = {
    membership_id: string;
    user_id: string;
    full_name: string;
    email: string;
    role: string;
    status: string;
    created_at: string;
};
type InviteRow = {
    id: string;
    organization_id: string;
    email: string;
    role: string;
    expires_at: string;
    invited_by: string;
    accepted_at: string | null;
    revoked_at: string | null;
    created_at: string;
};
type CreatedInvite = {
    invite_id: string;
    organization_id: string;
    email: string;
    role: string;
    token: string;
    expires_at: string;
};
export default function TeamPage() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const { workspace: organization } = useWorkspaceSession();
    const [loaded, setLoaded] = useState(false);
    const [clock, setClock] = useState(Date.now);
    const [busy, setBusy] = useState(false);
    const mutationLock = useRef(false);
    const [freshToken, setFreshToken] = useState("");
    const [message, setMessage] = useState("");
    const [members, setMembers] = useState<TeamMember[]>([]);
    const [invites, setInvites] = useState<InviteRow[]>([]);
    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteRole, setInviteRole] = useState("");
    const [expiresDays, setExpiresDays] = useState("7");
    const [freshLink, setFreshLink] = useState("");
    const [freshInviteEmail, setFreshInviteEmail] = useState("");
    const [copied, setCopied] = useState(false);
    const isAdmin = organization?.role === "owner" || organization?.role === "admin";
    const isOwner = organization?.role === "owner";
    const roleOptions = rolesForOrg(organization?.type).filter(role => isOwner || role.value !== "admin");
    const selectedInviteRole = roleOptions.find(role => role.value === inviteRole)?.value ?? roleOptions[0]?.value ?? "viewer";
    const orgId = organization?.id;
    const loadTeam = useCallback(async (id: string, signal?: AbortSignal) => {
        const membersQuery = supabase.rpc("dentaya_team_members", { p_organization_id: id });
        const invitesQuery = supabase.from("organization_invites")
            .select("id,organization_id,email,role,expires_at,invited_by,accepted_at,revoked_at,created_at")
            .eq("organization_id", id).order("created_at", { ascending: false });
        if (signal) {
            membersQuery.abortSignal(signal);
            invitesQuery.abortSignal(signal);
        }
        const [membersResult, invitesResult] = await Promise.all([membersQuery, invitesQuery]);
        if (signal?.aborted) return;
        if (membersResult.error)
            setMessage(dentayaError(membersResult.error, "Ekip üyeleri yüklenemedi."));
        if (invitesResult.error)
            setMessage(dentayaError(invitesResult.error, "Ekip davetleri yüklenemedi."));
        if (!membersResult.error) setMembers((membersResult.data ?? []) as TeamMember[]);
        if (!invitesResult.error) setInvites((invitesResult.data ?? []) as InviteRow[]);
        setLoaded(true);
    }, []);
    useEffect(() => {
        if (!orgId || !isAdmin) return;
        const controller = new AbortController();
        const recover = () => { setClock(Date.now()); void loadTeam(orgId, controller.signal); };
        void loadTeam(orgId, controller.signal);
        const expiryTimer = window.setInterval(() => setClock(Date.now()), 60_000);
        window.addEventListener("dentaya-network-restored", recover);
        return () => {
            controller.abort();
            window.clearInterval(expiryTimer);
            window.removeEventListener("dentaya-network-restored", recover);
        };
    }, [orgId, isAdmin, loadTeam]);
    async function createInvite(emailOverride?: string, roleOverride?: string) {
        if (!organization || !isAdmin || mutationLock.current)
            return;
        const email = (emailOverride ?? inviteEmail).trim().toLowerCase();
        const role = roleOverride ?? selectedInviteRole;
        if (!email || !isValidEmail(email) || email.length > 254) {
            setMessage(copy("Geçerli bir davet e-posta adresi yazın."));
            return;
        }
        if (!roleOptions.some(option => option.value === role)) { setMessage(copy("Bu kurum için geçerli bir ekip rolü seçin.")); return; }
        const expiry = Number(expiresDays);
        if (!Number.isInteger(expiry) || expiry < 1 || expiry > 30) { setMessage(copy("Davet süresi 1 ile 30 gün arasında olmalı.")); return; }
        mutationLock.current = true;
        setBusy(true);
        setMessage("");
        setFreshLink("");
        setCopied(false);
        setFreshToken("");
        try {
        const { data, error } = await supabase.rpc("dentaya_create_team_invite", {
            p_organization_id: organization.id,
            p_email: email,
            p_role: role,
            p_expires_days: expiry,
        });
        setBusy(false);
        if (error || !data) {
            setMessage(dentayaError(error, "Ekip daveti oluşturulamadı."));
            return;
        }
        const created = data as CreatedInvite;
        const link = `${window.location.origin}/invite?token=${encodeURIComponent(created.token)}`;
        setFreshLink(link);
        setFreshToken(created.token);
        setFreshInviteEmail(created.email);
        setInviteEmail("");
        await loadTeam(organization.id);
        } catch (error) { setMessage(dentayaError(error, "Ekip daveti oluşturulamadı.")); }
        finally { mutationLock.current = false; setBusy(false); }
    }
    async function copyInvite(code = false) {
        if (!freshLink)
            return;
        try {
            await navigator.clipboard.writeText(code ? freshToken : freshLink);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        }
        catch {
            setMessage("Davet bağlantısı panoya kopyalanamadı.");
        }
    }
    async function revokeInvite(id: string) {
        if (!organization || !isAdmin || mutationLock.current)
            return;
        if (!window.confirm(uiText(copy("Bu ekip davetini iptal etmek istiyor musunuz?")))) return;
        mutationLock.current = true;
        setBusy(true);
        setMessage("");
        try {
        const { error } = await supabase.rpc("dentaya_revoke_team_invite", { p_invite_id: id });
        setBusy(false);
        if (error) {
            setMessage(dentayaError(error, "Davet iptal edilemedi."));
            return;
        }
        await loadTeam(organization.id);
        } catch (error) { setMessage(dentayaError(error)); }
        finally { mutationLock.current = false; setBusy(false); }
    }
    async function setMemberStatus(member: TeamMember) {
        if (!organization || !isAdmin || mutationLock.current)
            return;
        if (member.user_id === organization.userId || member.role === "owner" || (!isOwner && member.role === "admin")) return;
        const next = member.status === "active" ? "suspended" : "active";
        if (next === "suspended" && !window.confirm(uiText(copy("Bu üyenin kurum erişimini kapatmak istiyor musunuz?")))) return;
        mutationLock.current = true;
        setBusy(true);
        setMessage("");
        try {
        const { error } = await supabase.rpc("dentaya_set_team_member_status", {
            p_membership_id: member.membership_id, p_status: next,
        });
        setBusy(false);
        if (error) {
            setMessage(dentayaError(error, "Ekip üyeliği güncellenemedi."));
            return;
        }
        await loadTeam(organization.id);
        } catch (error) { setMessage(dentayaError(error)); }
        finally { mutationLock.current = false; setBusy(false); }
    }
    async function changeRole(member: TeamMember, role: string) {
        if (!organization || !isOwner || mutationLock.current || member.role === "owner")
            return;
        if (role === member.role || !roleOptions.some(option => option.value === role)) return;
        if (!window.confirm(uiText(copy("Bu üyenin kurum rolünü değiştirmek istiyor musunuz?")))) return;
        mutationLock.current = true;
        setBusy(true);
        setMessage("");
        try {
        const { error } = await supabase.rpc("dentaya_set_team_member_role", {
            p_membership_id: member.membership_id, p_role: role,
        });
        setBusy(false);
        if (error) {
            setMessage(dentayaError(error, "Ekip rolü güncellenemedi."));
            return;
        }
        await loadTeam(organization.id);
        } catch (error) { setMessage(dentayaError(error)); }
        finally { mutationLock.current = false; setBusy(false); }
    }
    const pendingInvites = invites.filter(i => !i.accepted_at && !i.revoked_at && new Date(i.expires_at).getTime() > clock);
    if (isAdmin && !loaded) return <LoadingExperience title="Ekip yönetimi hazırlanıyor…"/>;
    if (!organization || !isAdmin) {
        return <UiNode as="main" className="team-directory">
          <ConnectionStatus />
          <UiNode as="header" className="team-header"><UiNode as="h1">Ekip Yönetimi</UiNode></UiNode>
          <UiNode as="div" className="team-access">
            <UiNode as="p">{!organization ? message || "Çalışma alanı bulunamadı." : "Ekip üyeleri ve davetler yalnız kurum sahibi veya yönetici tarafından yönetilebilir."}</UiNode>
            <UiNode as="div" className="team-commands">
              {organization && <Link href="/settings" className="team-command">Ayarlara Dön</Link>}
              <Link href="/invite" className="team-command">{copy("Davet koduyla katıl")}</Link>
            </UiNode>
          </UiNode>
        </UiNode>;
    }
    return <UiNode as="main" className="team-directory">
      <ConnectionStatus />
      <UiNode as="header" className="team-header">
        <UiNode as="h1">Ekip Yönetimi</UiNode>
        <UiNode as="span"><UserText>{organization.name}</UserText></UiNode>
      </UiNode>

      {message && <UiNode as="p" className="team-notice" role="status">{message}</UiNode>}

      <UiNode as="div" className="team-grid">
        <UiNode as="section" className="team-members" aria-labelledby="team-members-heading">
          <UiNode as="div" className="team-section-head">
            <UiNode as="h2" id="team-members-heading">Üyeler</UiNode>
            <UiNode as="span">{members.length.toLocaleString(intlLocale())}</UiNode>
          </UiNode>
          {members.length ? <UiNode as="div" className="team-member-scroll">
            <UiNode as="table" className="team-member-table">
              <UiNode as="thead"><UiNode as="tr">
                <UiNode as="th" scope="col">{uiText("Ad soyad")}</UiNode>
                <UiNode as="th" scope="col">{uiText("Rol")}</UiNode>
                <UiNode as="th" scope="col">Katılım</UiNode>
                <UiNode as="th" scope="col">{uiText("Durum")}</UiNode>
                <UiNode as="th" scope="col">{uiText("Yönetim")}</UiNode>
              </UiNode></UiNode>
              <UiNode as="tbody">{members.map(member => <UiNode as="tr" key={member.membership_id} className="team-member">
                <UiNode as="th" scope="row">
                  <UiNode as="div" className="team-member-name"><UiNode as="strong"><UserText>{member.full_name}</UserText></UiNode>
                    <UiNode as="span"><UserText>{member.email}</UserText></UiNode>
                  </UiNode>
                </UiNode>
                <UiNode as="td">
                  {isOwner && member.role !== "owner"
                      ? <UiNode as="select" value={member.role} disabled={busy}
                          aria-label={uiText("Rol")} onChange={event => void changeRole(member, event.target.value)}>
                          {roleOptions.map(role => <UiNode as="option" key={role.value} value={role.value}>{role.label}</UiNode>)}
                        </UiNode>
                      : roleLabel(member.role)}
                </UiNode>
                <UiNode as="td">{formatDate(member.created_at, intlLocale())}</UiNode>
                <UiNode as="td"><UiNode as="span" className="team-member-status" data-active={member.status === "active"}>
                  {member.status === "active" ? uiText("Aktif") : "Pasif"}
                </UiNode></UiNode>
                <UiNode as="td">
                  {member.role !== "owner" && member.user_id !== organization.userId && (isOwner || member.role !== "admin")
                      && <UiNode as="button" type="button" className="team-command" disabled={busy} onClick={() => void setMemberStatus(member)}>
                          {member.status === "active" ? "Pasifleştir" : "Aktifleştir"}
                        </UiNode>}
                </UiNode>
              </UiNode>)}</UiNode>
            </UiNode>
          </UiNode> : <UiNode as="p" className="team-notice">Ekip üyesi bulunamadı.</UiNode>}
          <UiNode as="p" className="team-member-policy">Kurum sahibi sabittir. Rol değiştirme yalnız kurum sahibindedir.</UiNode>
        </UiNode>

        <UiNode as="aside" className="team-invitations">
          <UiNode as="section" aria-labelledby="team-create-invite">
            <UiNode as="div" className="team-section-head"><UiNode as="h2" id="team-create-invite">Yeni ekip daveti</UiNode></UiNode>
            <UiNode as="form" className="team-form" noValidate onSubmit={event => { event.preventDefault(); void createInvite(); }}>
              <UiNode as="label" className="team-field"><UiNode as="span">{uiText("E-posta")}</UiNode>
                <UiNode as="input" type="email" required value={inviteEmail} onChange={event => setInviteEmail(event.target.value)}/>
              </UiNode>
              <UiNode as="div" className="team-side-by-side">
                <UiNode as="label" className="team-field"><UiNode as="span">{uiText("Rol")}</UiNode>
                  <UiNode as="select" value={selectedInviteRole} onChange={event => setInviteRole(event.target.value)}>
                    {roleOptions.map(role => <UiNode as="option" key={role.value} value={role.value}>{role.label}</UiNode>)}
                  </UiNode>
                </UiNode>
                <UiNode as="label" className="team-field"><UiNode as="span">Süre</UiNode>
                  <UiNode as="select" value={expiresDays} onChange={event => setExpiresDays(event.target.value)}>
                    <UiNode as="option" value="1">1 gün</UiNode><UiNode as="option" value="3">3 gün</UiNode>
                    <UiNode as="option" value="7">7 gün</UiNode><UiNode as="option" value="14">14 gün</UiNode><UiNode as="option" value="30">30 gün</UiNode>
                  </UiNode>
                </UiNode>
              </UiNode>
              <UiNode as="button" type="submit" className="team-command team-primary" disabled={busy}>
                <DentayaIcon name="team" size={14}/>Davet Bağlantısı Oluştur
              </UiNode>
            </UiNode>

            {freshLink && <UiNode as="div" className="team-invite-result">
              <UiNode as="strong">Davet hazır</UiNode>
              <UiNode as="span"><UserText>{freshInviteEmail}</UserText></UiNode>
              <UiNode as="code"><UserText>{freshLink}</UserText></UiNode>
              <UiNode as="p">{copy("Masaüstü uygulamasında alıcı Ekip Daveti ekranını açıp davet kodunu girebilir. Yerel uygulama bağlantısı başka bir cihazda uygulama açıkken çalışır.")}</UiNode>
              <UiNode as="div" className="team-commands">
                <UiNode as="button" type="button" className="team-command" onClick={() => void copyInvite(true)}>{copy("Davet Kodunu Kopyala")}</UiNode>
                <UiNode as="button" type="button" className="team-command" onClick={() => void copyInvite()}>{copied ? "Kopyalandı" : "Bağlantıyı Kopyala"}</UiNode>
                <Link href="/invite" className="team-command">{copy("Davet koduyla katıl")}</Link>
              </UiNode>
            </UiNode>}
          </UiNode>

          <UiNode as="section" aria-labelledby="team-pending-invites">
            <UiNode as="div" className="team-section-head">
              <UiNode as="h2" id="team-pending-invites">Bekleyen davetler</UiNode>
              <UiNode as="span">{pendingInvites.length.toLocaleString(intlLocale())}</UiNode>
            </UiNode>
            {pendingInvites.length ? <UiNode as="ul" className="team-pending">
              {pendingInvites.map(invite => <UiNode as="li" key={invite.id}>
                <UiNode as="strong"><UserText>{invite.email}</UserText></UiNode>
                <UiNode as="span">{roleLabel(invite.role)} · {formatExpiry(invite.expires_at, clock)}</UiNode>
                <UiNode as="div" className="team-commands">
                  <UiNode as="button" type="button" className="team-command" disabled={busy} onClick={() => void createInvite(invite.email, invite.role)}>Yeni Bağlantı</UiNode>
                  <UiNode as="button" type="button" className="team-command" disabled={busy} onClick={() => void revokeInvite(invite.id)}>İptal Et</UiNode>
                </UiNode>
              </UiNode>)}
            </UiNode> : <UiNode as="p" className="team-notice">Bekleyen ekip daveti yok.</UiNode>}
          </UiNode>
          <UiNode as="p" className="team-member-policy">
            {organization.type === "clinic" ? "Klinik rolleri" : organization.type === "laboratory" ? "Laboratuvar rolleri" : organization.type === "academic" ? workspaceText(locale).academic : "Kurye rolleri"}
            {" · "}{roleOptions.map(role => uiText(role.label)).join(" · ")}
          </UiNode>
        </UiNode>
      </UiNode>
    </UiNode>;
}
function rolesForOrg(type: WorkspaceType | undefined) {
    if (type === "clinic")
        return [
            { value: "admin", label: "Yönetici" }, { value: "dentist", label: "Diş Hekimi" },
            { value: "assistant", label: "Klinik Asistanı" }, { value: "viewer", label: "Salt Okunur" },
        ];
    if (type === "laboratory")
        return [
            { value: "admin", label: "Yönetici" }, { value: "technician", label: "Diş Teknisyeni" }, { value: "viewer", label: "Salt Okunur" },
        ];
    if (type === "academic")
        return [{ value: "admin", label: "Yönetici" }, { value: "viewer", label: "Salt Okunur" }];
    return [
        { value: "admin", label: "Yönetici" }, { value: "courier", label: "Kurye" }, { value: "viewer", label: "Salt Okunur" },
    ];
}
function roleLabel(role: string) {
    return ({ owner: "Kurum Sahibi", admin: "Yönetici", dentist: "Diş Hekimi", assistant: "Klinik Asistanı",
        technician: "Diş Teknisyeni", courier: "Kurye", viewer: "Salt Okunur" } as Record<string, string>)[role] ?? role;
}
function formatDate(value: string, localeTag: string = "tr-TR") {
    return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}
function formatExpiry(value: string, clock: number) {
    const days = Math.max(0, Math.ceil((new Date(value).getTime() - clock) / (24 * 60 * 60 * 1000)));
    return days > 0 ? `${days} gün kaldı` : "Süresi doldu";
}

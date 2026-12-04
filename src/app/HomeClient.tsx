"use client";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import type { RealtimeChannel, User, } from "@supabase/supabase-js";
import HomeDashboard from "@/app/HomeDashboard";
import { loadHomeDashboard } from "@/lib/load-home-dashboard";
import type { HomeCounts } from "@/lib/home-dashboard";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import { workspaceText } from "@/lib/i18n/workspace-rc64";
type OrgType = "clinic" | "laboratory" | "courier";
type Organization = {
    id: string;
    name: string;
    org_type: OrgType;
    demo_mode: boolean;
};
type Membership = {
    organization_id: string;
    role: string;
    status: string;
};
type Profile = {
    full_name: string | null;
    email: string | null;
};
type CaseStatus = "new" | "accepted" | "design" | "approval" | "production" | "qc" | "ready" | "shipped" | "delivered" | "cancelled";
type CaseRow = {
    id: string;
    case_number: string;
    patient_reference: string;
    title: string;
    status: CaseStatus;
    priority: "low" | "normal" | "high" | "urgent";
    due_date: string | null;
    updated_at: string;
};
type ShipmentRow = {
    id: string;
    tracking_code: string | null;
    courier_name: string | null;
    status: "created" | "pickup_requested" | "picked_up" | "in_transit" | "delivered" | "cancelled";
    updated_at: string;
};
export default function HomePage() {
    const { locale } = useTranslation();
    const copy = workspaceText(locale);
    const [dashboardCounts, setDashboardCounts] = useState<HomeCounts | null>(null);
    const [dashboardLoading, setDashboardLoading] = useState(false);
    const [dashboardUpdatedAt, setDashboardUpdatedAt] = useState<string | null>(null);
    const dashboardRequestRef = useRef(0);
    const dashboardOrgRef = useRef("");
    const workspaceScopeRef = useRef({ userId: "", orgId: "", request: 0, mounted: false });
    const [booting, setBooting] = useState(true);
    const [user, setUser] = useState<User | null>(null);
    const [profile, setProfile] = useState<Profile | null>(null);
    const [membership, setMembership] = useState<Membership | null>(null);
    const [organization, setOrganization] = useState<Organization | null>(null);
    const [cases, setCases] = useState<CaseRow[]>([]);
    const [shipments, setShipments] = useState<ShipmentRow[]>([]);
    const [message, setMessage] = useState("");
    const dashboardLoaderRef = useRef<(currentOrg: Organization) => Promise<void>>(async () => undefined);
    const clearOrganization = useCallback(() => {
        workspaceScopeRef.current.orgId = "";
        dashboardRequestRef.current++;
        dashboardOrgRef.current = "";
        setMembership(null);
        setOrganization(null);
        setCases([]);
        setShipments([]);
        setDashboardCounts(null);
        setDashboardUpdatedAt(null);
        setDashboardLoading(false);
    }, []);
    const loadWorkspace = useCallback(async (currentUser: User) => {
        const scope = workspaceScopeRef.current;
        if (!scope.mounted || scope.userId !== currentUser.id)
            return;
        const request = ++scope.request;
        const isCurrent = () => scope.mounted && scope.userId === currentUser.id && scope.request === request;
        setMessage("");
        const [profileResult, membershipResult,] = await Promise.all([
            supabase
                .from("profiles")
                .select("full_name,email")
                .eq("id", currentUser.id)
                .maybeSingle(),
            getActiveMembership(currentUser.id),
        ]);
        if (!isCurrent())
            return;
        if (profileResult.error) {
            setMessage(profileResult.error
                .message);
        }
        setProfile((profileResult.data ??
            null) as Profile | null);
        if (membershipResult.error) {
            setMessage(membershipResult.error
                .message);
            clearOrganization();
            return;
        }
        const currentMembership = (membershipResult.data ??
            null) as Membership | null;
        setMembership(currentMembership);
        if (!currentMembership) {
            clearOrganization();
            return;
        }
        const { data: orgData, error: orgError, } = await supabase
            .from("organizations")
            .select(`
            id,
            name,
            org_type,
            demo_mode
            `)
            .eq("id", currentMembership.organization_id)
            .maybeSingle();
        if (!isCurrent())
            return;
        if (orgError ||
            !orgData) {
            setMessage(orgError?.message ??
                "Kurum bilgisi alınamadı.");
            clearOrganization();
            return;
        }
        const currentOrg = orgData as Organization;
        scope.orgId = currentOrg.id;
        setOrganization(currentOrg);
        await dashboardLoaderRef.current(currentOrg);
    }, [clearOrganization]);
    const loadDashboardData = useCallback(async (currentOrg: Organization) => {
        const scope = workspaceScopeRef.current;
        if (!scope.mounted || !scope.userId || scope.orgId !== currentOrg.id)
            return;
        const workspaceRequest = scope.request, userId = scope.userId;
        const request = ++dashboardRequestRef.current;
        const isCurrent = () => scope.mounted && scope.userId === userId && scope.orgId === currentOrg.id && scope.request === workspaceRequest && request === dashboardRequestRef.current;
        if (dashboardOrgRef.current !== currentOrg.id) {
            dashboardOrgRef.current = currentOrg.id;
            setCases([]);
            setShipments([]);
            setDashboardCounts(null);
            setDashboardUpdatedAt(null);
        }
        setDashboardLoading(true);
        try {
            const data = await loadHomeDashboard(currentOrg);
            if (!isCurrent())
                return;
            setCases(data.cases as CaseRow[]);
            setShipments(data.shipments as ShipmentRow[]);
            setDashboardCounts(data.counts);
            setDashboardUpdatedAt(new Date().toISOString());
            setMessage("");
        }
        catch {
            if (isCurrent())
                setMessage("Çalışma alanı bilgilerine ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.");
        }
        finally {
            if (isCurrent())
                setDashboardLoading(false);
        }
    }, []);
    useEffect(() => {
        dashboardLoaderRef.current =
            loadDashboardData;
    }, [loadDashboardData]);
    useEffect(() => {
        let mounted = true, authRevision = 0, observedSession = false;
        const scope = workspaceScopeRef.current;
        scope.mounted = true;
        function applySession(nextUser: User | null) {
            if (!mounted)
                return;
            const nextUserId = nextUser?.id ?? "";
            const changed = scope.userId !== nextUserId;
            setUser(nextUser);
            if (observedSession && !changed)
                return;
            observedSession = true;
            const revision = ++authRevision;
            scope.userId = nextUserId;
            scope.request++;
            clearOrganization();
            setProfile(null);
            setMessage("");
            setBooting(!!nextUser);
            if (nextUser) {
                // Keep database work outside the auth notification callback.
                queueMicrotask(() => {
                    if (!mounted || revision !== authRevision)
                        return;
                    void loadWorkspace(nextUser).finally(() => {
                        if (mounted && revision === authRevision)
                            setBooting(false);
                    });
                });
            }
        }
        async function boot() {
            const revision = authRevision;
            const { data, } = await supabase.auth
                .getSession();
            if (!mounted || revision !== authRevision) {
                return;
            }
            applySession(data.session?.user ?? null);
        }
        void boot();
        const { data: listener, } = supabase.auth.onAuthStateChange((_event, session) => {
            applySession(session?.user ?? null);
        });
        return () => {
            mounted = false;
            authRevision++;
            scope.mounted = false;
            scope.userId = "";
            scope.orgId = "";
            scope.request++;
            listener.subscription.unsubscribe();
        };
    }, [clearOrganization, loadWorkspace]);
    useEffect(() => {
        if (!organization) {
            return;
        }
        let channel: RealtimeChannel | null = null;
        if (organization.org_type ===
            "courier") {
            channel = supabase
                .channel(`home-shipments-${organization.id}`)
                .on("postgres_changes", {
                event: "*",
                schema: "public",
                table: "shipments",
                filter: `courier_org_id=eq.${organization.id}`,
            }, () => {
                loadDashboardData(organization);
            })
                .subscribe();
        }
        else {
            channel = supabase
                .channel(`home-cases-${organization.id}`)
                .on("postgres_changes", {
                event: "*",
                schema: "public",
                table: "cases",
                filter: `${organization.org_type === "clinic" ? "clinic_org_id" : "lab_org_id"}=eq.${organization.id}`,
            }, () => {
                loadDashboardData(organization);
            })
                .subscribe();
        }
        return () => {
            if (channel) {
                supabase.removeChannel(channel);
            }
        };
    }, [
        organization,
        loadDashboardData,
    ]);
    useEffect(() => {
        if (!organization)
            return;
        const refresh = () => { if (document.visibilityState === "visible")
            void loadDashboardData(organization); };
        const timer = window.setInterval(refresh, 60000);
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("dentaya-network-restored", refresh);
        return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("dentaya-network-restored", refresh); };
    }, [organization, loadDashboardData]);
    async function signOut() {
        await supabase.auth.signOut({scope:'local'});
        setMessage("");
    }
    if (booting) return <LoadingExperience title="Çalışma alanı hazırlanıyor..."/>;
    if (user && membership && organization) {
        return <HomeDashboard organization={organization} userId={user.id} name={profile?.full_name ?? ""} role={membership.role} cases={cases} shipments={shipments} counts={dashboardCounts} loading={dashboardLoading} error={message} updatedAt={dashboardUpdatedAt} onRefresh={() => void loadDashboardData(organization)} onSignOut={() => void signOut()}/>;
    }
    return <UiNode as="main" className="dy-workspace-access" translateChildren={false}>
        <UiNode as="p" role="alert">{copy.unavailable}</UiNode>
        <Link href="/workspace-entry">{copy.choose}</Link>
    </UiNode>;
}

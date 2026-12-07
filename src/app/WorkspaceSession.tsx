'use client';

import UiNode from '@/lib/i18n/UiNode';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import { canAccessWorkspaceRoute, routeRoot } from '../../electron/workspace-policy.cjs';
import { activeOrganizationPreference, listWorkspaces, rememberOrganization, workspacePolicy, type Workspace } from '@/lib/workspace-membership';
import { enterAyaWorkspace } from '@/lib/aya-storage-scope';
import { isRememberedSessionRemoval, isWindowScopedSession, signOutCurrentDevice, supabase } from '@/lib/supabase';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { useTranslation } from '@/lib/i18n';
import Link from '@/lib/i18n/UiLink';

type WorkspaceSession = {
    ready: boolean;
    userId: string | null;
    workspace: Workspace | null;
    workspaces: Workspace[];
    error: boolean;
};
const initial: WorkspaceSession = {ready:false,userId:null,workspace:null,workspaces:[],error:false};
type SignOutState = 'idle' | 'closing' | 'error';
const WorkspaceContext = createContext({ ...initial, reload: () => {}, signOut: () => {}, signOutState: 'idle' as SignOutState });

export function useWorkspaceSession() { return useContext(WorkspaceContext); }

export function WorkspaceSessionProvider({children}: {children: ReactNode}) {
    const pathname = usePathname();
    const currentRoot = routeRoot(pathname);
    const isolated = authenticationRoutes.has(currentRoot) || isolatedLocalRoutes.has(currentRoot);
    const [state, setState] = useState(initial);
    const revision = useRef(0);
    const signOutStatus = useRef<SignOutState>('idle');
    const [signOutState, setSignOutState] = useState<SignOutState>('idle');
    const [resolvedIsolation,setResolvedIsolation] = useState<boolean | null>(null);
    const invalidate = useCallback(() => ++revision.current, []);
    const closeAccount = useCallback(async () => {
        if (signOutStatus.current === 'closing') return;
        signOutStatus.current = 'closing';
        setSignOutState('closing');
        ++revision.current;
        enterAyaWorkspace(null, null);
        void window.dentayaDesktop?.bindWorkspace?.(null).catch(() => {});
        setState(initial);
        if (await signOutCurrentDevice()) window.location.replace('/login');
        else {
            signOutStatus.current = 'error';
            setSignOutState('error');
        }
    }, []);
    const signOut = useCallback(() => {
        if (signOutStatus.current === 'idle' && !window.dispatchEvent(new CustomEvent('dentaya:before-navigation', {cancelable:true, detail:{href:'/login'}}))) return;
        void closeAccount();
    }, [closeAccount]);
    const refresh = useCallback(async (session: Session | null) => {
        if (signOutStatus.current !== 'idle') return;
        const current = ++revision.current;
        const userId = session?.user.id ?? null;
        const desktop = window.dentayaDesktop;
        const root = routeRoot(window.location.pathname);
        const isolatedRequest = authenticationRoutes.has(root) || isolatedLocalRoutes.has(root);
        if (!session || !userId || isolatedRequest) {
            setResolvedIsolation(isolatedRequest);
            enterAyaWorkspace(null, null);
            setState({...initial, ready:true});
            void desktop?.bindWorkspace?.(null).catch(() => {});
            return;
        }
        let workspaces: Workspace[];
        try { workspaces = await listWorkspaces(userId); }
        catch {
            if (current === revision.current) {
                setResolvedIsolation(isolatedRequest);
                enterAyaWorkspace(userId, null);
                setState({...initial, userId, ready:true,error:true});
                void desktop?.bindWorkspace?.(null).catch(() => {});
            }
            return;
        }
        if (current !== revision.current) return;
        const id = activeOrganizationPreference(userId);
        const workspace = workspaces.find(item => item.id === id) ?? (workspaces.length === 1 ? workspaces[0] : null);
        if (workspace?.id !== id) rememberOrganization(userId, workspace?.id ?? null);
        enterAyaWorkspace(userId, workspace?.id ?? null);
        // The renderer's membership and the desktop's capability are separate checks.
        // A local service validates the same session before opening a CAD window.
        await desktop?.bindWorkspace?.(workspace ? { organizationId: workspace.id, accessToken: session.access_token, windowScoped: isWindowScopedSession() } : null).catch(() => {});
        if (current !== revision.current) return;
        setResolvedIsolation(isolatedRequest);
        setState({ready:true, userId, workspace, workspaces, error:false});
    }, []);

    const reload = useCallback(() => {
        if (signOutStatus.current !== 'idle') return;
        const before = revision.current;
        void supabase.auth.getSession().then(({data}) => { if (before === revision.current) void refresh(data.session); });
    }, [refresh]);
    useEffect(() => {
        let active = true;
        let observedUser = '';
        const {data: listener} = supabase.auth.onAuthStateChange((_event, session) => {
            if (signOutStatus.current !== 'idle') return;
            const user = session?.user.id ?? '';
            if (user !== observedUser || !session) {
                observedUser = user;
                ++revision.current;
                enterAyaWorkspace(user || null, null);
                setState({...initial,userId:user || null});
                void window.dentayaDesktop?.bindWorkspace?.(null).catch(() => {});
            }
            queueMicrotask(() => { if (active) void refresh(session); });
        });
        function onStorage(event: StorageEvent) {
            if (signOutStatus.current !== 'idle') return;
            if (isRememberedSessionRemoval(event) && observedUser) {
                const root = routeRoot(window.location.pathname);
                if (!authenticationRoutes.has(root) && !isolatedLocalRoutes.has(root)) void closeAccount();
                return;
            }
            if (!event.key?.startsWith('dentaya:active-organization:')) return;
            ++revision.current;
            setState(initial);
            reload();
        }
        window.addEventListener('storage', onStorage);
        window.addEventListener('dentaya-network-restored', reload);
        return () => {
            active = false;
            invalidate();
            listener.subscription.unsubscribe();
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('dentaya-network-restored', reload);
        };
    }, [refresh, reload, invalidate, closeAccount]);
    useEffect(() => { reload(); }, [isolated, reload]);
    return <WorkspaceContext.Provider value={{...(isolated === resolvedIsolation ? state : initial),reload,signOut,signOutState}}>{children}</WorkspaceContext.Provider>;
}

const authenticationRoutes = new Set(['/login','/register','/auth']);
const isolatedLocalRoutes = new Set(['/demo','/local-aya']);
const publicRoutes = new Set(['/login','/register','/auth','/invite','/workspace-entry','/demo','/local-aya','/training','/start','/tooth-setup-preview','/mini-game']);
const localRoutes = new Set(['/ai','/settings']);
export function isStandaloneWorkspacePage(pathname: string) { return publicRoutes.has(routeRoot(pathname)); }

export function WorkspaceAccess({children}: {children: ReactNode}) {
    const pathname = usePathname();
    const router = useRouter();
    const {locale}=useTranslation();
    const copy=workspaceText(locale);
    const {ready,userId,workspace,error,reload,signOut,signOutState}=useWorkspaceSession();
    const root = routeRoot(pathname);
    const local = localRoutes.has(root) && (!userId || !workspace);
    let destination: string | null = null;
    if (ready && !publicRoutes.has(root) && !local && !workspace && !error) destination = userId ? '/workspace-entry' : '/login';
    useEffect(() => {if(destination)router.replace(destination);},[destination,router]);
    if (signOutState !== 'idle') return <UiNode as="main" translateChildren={false} className="dy-workspace-access" aria-busy={signOutState === 'closing'}>
        {signOutState === 'error' ? <><UiNode as="p" translateChildren={false} role="alert">{copy.signOutError}</UiNode><UiNode as="button" translateChildren={false} type="button" onClick={signOut}>{copy.retry}</UiNode></> : <UiNode as="p" translateChildren={false} role="status">{copy.signingOut}</UiNode>}
    </UiNode>;
    if (root === '/local-aya' && (!ready || userId || workspace)) {
        return <UiNode as="main" translateChildren={false} className="dy-workspace-access" aria-busy="true"><UiNode as="p" translateChildren={false} role="status">{copy.loading}</UiNode></UiNode>;
    }
    if (publicRoutes.has(root)) return children;
    if (!ready || destination) return <UiNode as="main" translateChildren={false} className="dy-workspace-access" aria-busy="true"><UiNode as="p" translateChildren={false} role="status">{copy.loading}</UiNode></UiNode>;
    if (error && !local) return <UiNode as="main" translateChildren={false} className="dy-workspace-access"><UiNode as="p" translateChildren={false} role="alert">{copy.unavailable}</UiNode><UiNode as="button" translateChildren={false} type="button" onClick={reload}>{copy.retry}</UiNode></UiNode>;
    if (!local && !canAccessWorkspaceRoute(workspace, pathname)) return <UiNode as="main" translateChildren={false} className="dy-workspace-access"><UiNode as="p" translateChildren={false} role="alert">{copy.denied}</UiNode><Link href={workspace ? workspacePolicy[workspace.type].home : '/workspace-entry'}>{copy.returnHome}</Link></UiNode>;
    return <UiNode as="div" translateChildren={false} className="dy-workspace-scope" key={workspace?.id ?? userId ?? 'local'}>{children}</UiNode>;
}

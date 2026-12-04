'use client';

import UiNode from '@/lib/i18n/UiNode';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/i18n/UiLink';
import { useTranslation } from '@/lib/i18n';
import { useWorkspaceSession } from '@/app/WorkspaceSession';
import { activeOrganizationPreference, rememberOrganization, workspacePolicy, type Workspace } from '@/lib/workspace-membership';
import type { WorkspaceType } from '../../../electron/workspace-policy.cjs';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { supabase } from '@/lib/supabase';
import { readPendingTeamInvite } from '@/lib/team-invite';
import { BrandLogo } from '@/app/BrandLogo';
import DentayaIcon from '@/app/DentayaIcon';

const types = [
    ['clinic','clinic','clinicDescription'],
    ['laboratory','lab','laboratoryDescription'],
    ['academic','guide','academicDescription'],
    ['courier','logistics','courierDescription'],
] as const;

export default function WorkspaceEntry() {
    const { locale } = useTranslation();
    const copy = workspaceText(locale);
    const router = useRouter();
    const {ready,userId,workspaces,error,reload} = useWorkspaceSession();
    const [type,setType] = useState<WorkspaceType>('clinic');
    const [name,setName] = useState('');
    const [busy,setBusy] = useState(false);
    const [failed,setFailed] = useState(false);
    const creating = useRef(false);

    function select(workspace: Workspace) {
        if (!userId || workspace.userId !== userId) return;
        if (!window.dispatchEvent(new CustomEvent('dentaya:before-navigation',{cancelable:true,detail:{href:workspacePolicy[workspace.type].home}}))) return;
        if (!rememberOrganization(userId, workspace.id) && workspaces.length > 1) {
            setFailed(true);
            return;
        }
        window.location.replace(workspacePolicy[workspace.type].home);
    }

    useEffect(() => {
        if (!ready) return;
        if (!userId) router.replace('/login');
        else if (readPendingTeamInvite()) router.replace('/invite');
        else if (!error && new URLSearchParams(window.location.search).get('choose') !== '1') {
            const selected = workspaces.find(item => item.id === activeOrganizationPreference(userId));
            if (selected) router.replace(workspacePolicy[selected.type].home);
        }
    },[ready,userId,error,workspaces,router]);

    async function create(event: FormEvent) {
        event.preventDefault();
        if (creating.current || !userId || workspaces.length > 0 || name.trim().length < 2) return;
        creating.current = true;
        setBusy(true);
        setFailed(false);
        try {
            const {data,error} = await supabase.rpc('create_my_organization',{p_name:name.trim(),p_org_type:type});
            if (error || !data) { setFailed(true); return; }
            rememberOrganization(userId,data);
            window.location.replace(workspacePolicy[type].home);
        } catch { setFailed(true); }
        finally {creating.current=false;setBusy(false);}
    }

    if (!ready || !userId) return <UiNode as="main" translateChildren={false} className="dy-workspace-access"><UiNode as="p" translateChildren={false} role="status">{copy.loading}</UiNode></UiNode>;
    return <UiNode as="main" translateChildren={false} className="dy-workspace-access">
        <UiNode as="section" translateChildren={false} className="dy-workspace-dialog">
            <UiNode as="header" translateChildren={false}><BrandLogo width={151} height={34}/><UiNode as="h1" translateChildren={false}>{workspaces.length ? copy.choose : copy.create}</UiNode></UiNode>
            {error ? <UiNode as="p" translateChildren={false} role="alert">{copy.unavailable} <UiNode as="button" translateChildren={false} type="button" onClick={reload}>{copy.retry}</UiNode></UiNode>
                : workspaces.length ? <UiNode as="div" translateChildren={false} className="dy-workspace-options">{workspaces.map(workspace => <UiNode as="button" translateChildren={false} type="button" key={workspace.id} onClick={() => select(workspace)}>
                    <DentayaIcon name={types.find(([id]) => id === workspace.type)![1]} size={22}/>
                    <UiNode as="span" translateChildren={false}><UiNode as="strong" translateChildren={false}>{workspace.name}</UiNode><UiNode as="small" translateChildren={false}>{copy[workspace.type]}</UiNode></UiNode>
                </UiNode>)}</UiNode> : <UiNode as="form" translateChildren={false} onSubmit={create}>
                    <UiNode as="div" translateChildren={false} className="dy-workspace-options" role="group" aria-label={copy.choose}>{types.map(([id,icon,description]) => <UiNode as="button" translateChildren={false} key={id} type="button" aria-pressed={type===id} onClick={()=>setType(id)}>
                        <DentayaIcon name={icon} size={22}/><UiNode as="span" translateChildren={false}><UiNode as="strong" translateChildren={false}>{copy[id]}</UiNode><UiNode as="small" translateChildren={false}>{copy[description]}</UiNode></UiNode>
                    </UiNode>)}</UiNode>
                    <UiNode as="label" translateChildren={false}>{copy.orgName}<UiNode as="input" translateChildren={false} required minLength={2} maxLength={120} value={name} onChange={event=>setName(event.target.value)}/></UiNode>
                    <UiNode as="button" translateChildren={false} type="submit" disabled={busy}>{copy.create}</UiNode>
                </UiNode>}
            {failed && <UiNode as="p" translateChildren={false} role="alert">{workspaces.length ? copy.unavailable : copy.draftError}</UiNode>}
            <UiNode as="footer" translateChildren={false}><Link href="/invite">{copy.join}</Link><UiNode as="button" translateChildren={false} type="button" onClick={()=>void supabase.auth.signOut({scope:'local'})}>{copy.logOut}</UiNode></UiNode>
        </UiNode>
    </UiNode>;
}

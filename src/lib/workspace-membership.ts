import { supabase } from './supabase';
import policy from '../../electron/workspace-policy.json';
import type { WorkspaceAuthority, WorkspaceType } from '../../electron/workspace-policy.cjs';

const key = 'dentaya:active-organization';
const organizationIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type ActiveMembership = { organization_id: string; role: string; status: string };
export type Workspace = WorkspaceAuthority & { id: string; name: string; userId: string };
export { policy as workspacePolicy };

export function isOrganizationId(value: unknown): value is string {
    return typeof value === 'string' && organizationIdPattern.test(value);
}

export function activeOrganizationPreference(userId: string) {
    try {
        const id = localStorage.getItem(key + ':' + userId);
        return isOrganizationId(id) ? id : null;
    } catch { return null; }
}

export function rememberOrganization(userId: string, id: string | null) {
    try {
        if (isOrganizationId(id)) localStorage.setItem(key + ':' + userId, id);
        else localStorage.removeItem(key + ':' + userId);
        return true;
    } catch { return false; }
}

export function getActiveMemberships(userId: string) {
    return supabase.from('memberships').select('organization_id,role,status')
        .eq('user_id', userId).eq('status', 'active').order('organization_id');
}

export async function getActiveMembership(userId: string) {
    const selectedId = activeOrganizationPreference(userId);
    const query = getActiveMemberships(userId);
    const {data, error} = await (selectedId ? query.eq('organization_id', selectedId).limit(1) : query.limit(2));
    return {data: data?.length === 1 ? data[0] as ActiveMembership : null, error};
}

export async function listWorkspaces(userId: string): Promise<Workspace[]> {
    const { data: memberships, error } = await getActiveMemberships(userId);
    if (error) throw error;
    if (!memberships?.length) return [];
    const roles = new Map(memberships.map(membership => [membership.organization_id, membership.role as string]));
    const { data, error: orgError } = await supabase.from('organizations').select('id,name,org_type').in('id', [...roles.keys()]).order('name');
    if (orgError) throw orgError;
    return (data ?? []).flatMap(org => roles.has(org.id) && Object.hasOwn(policy, org.org_type)
        ? [{id: org.id, name: org.name, type: org.org_type as WorkspaceType, role: roles.get(org.id)!, userId}]
        : []);
}

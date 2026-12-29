// A renderer holds only one workspace. Preserve old records on disk while
// avoiding automatic migration of unattributed conversations into a workspace.
let scope = '';
let revision = 0;
export const ayaScopeEvent = 'dentaya:aya-workspace-scope';

export function enterAyaWorkspace(userId: string | null, organizationId: string | null) {
    const next = userId ? `:${userId}:${organizationId ?? 'local'}` : '';
    if (next === scope) return;
    scope = next;
    revision += 1;
    window.dispatchEvent(new Event(ayaScopeEvent));
}

export function ayaScopedKey(key: string) {
    return key + scope;
}

export function ayaScopeRevision() {
    return revision;
}

// CAD messages and proposals live only in this renderer. Bind them to the
// current authenticated workspace without sending account IDs to inference.
export function ayaCadSessionScope(
    userId: string | undefined,
    organizationId: string | undefined,
    projectId: string | undefined,
    sourceKey: string,
    unitId: string | undefined,
) {
    if (!userId || !organizationId || !projectId || scope !== `:${userId}:${organizationId}`) return '';
    const key = JSON.stringify([revision, projectId, sourceKey, unitId ?? '']);
    // The native bridge bounds scope strings. Never allow a truncated key.
    return key.length <= 200 ? key : '';
}

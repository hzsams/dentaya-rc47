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

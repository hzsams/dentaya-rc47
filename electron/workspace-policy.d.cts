import policy from './workspace-policy.json';

export type WorkspaceType = keyof typeof policy;
export type WorkspaceAuthority = { type: WorkspaceType; role: string };

export function routeRoot(value: unknown): string;
export function canAccessWorkspaceRoute(workspace: WorkspaceAuthority | null, route: unknown): boolean;
export function canProposeWorkspaceAction(workspace: WorkspaceAuthority | null, action: unknown): boolean;

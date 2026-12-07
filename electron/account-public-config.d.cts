export type DesktopAccountConnection = {url:string; key:string; kind:'publishable'|'anon'};
export function normalizeDesktopAccountConnection(input: unknown): DesktopAccountConnection | null;

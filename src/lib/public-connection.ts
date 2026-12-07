import { normalizeDesktopAccountConnection, type DesktopAccountConnection } from '../../electron/account-public-config.cjs';

type PublicConnectionInput = { url?: string; publishableKey?: string; anonKey?: string };

export const desktopAccountBootstrapId = 'dentaya-desktop-account';

/** Public configuration is optional for local tools. Empty template values are absent. */
export function resolvePublicConnection(input: PublicConnectionInput) {
  const url = input.url?.trim() || null;
  const publishable = input.publishableKey?.trim() || null;
  const anon = input.anonKey?.trim() || null;
  const key = publishable || anon;
  let validUrl = false;
  if (url) {
    try {
      const parsed = new URL(url);
      validUrl = ['https:', 'http:'].includes(parsed.protocol) && Boolean(parsed.hostname) &&
        !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    } catch { /* Keep the local application usable while setup is corrected. */ }
  }
  const isConfigured = Boolean(validUrl && key);
  return {
    isConfigured,
    status: url && !validUrl ? 'invalid' as const : isConfigured ? 'configured' as const : 'missing' as const,
    url,
    keySource: publishable ? 'publishable' as const : anon ? 'anon' as const : null,
    clientUrl: isConfigured ? url! : 'http://127.0.0.1:54321',
    clientKey: isConfigured ? key! : 'dentaya-public-key-not-configured',
  };
}

function readBuiltInConnection() {
  return resolvePublicConnection({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}

export function readRuntimeDesktopAccountConnection(env: NodeJS.ProcessEnv = process.env): DesktopAccountConnection | null {
  const publishable = env.DENTAYA_RUNTIME_SUPABASE_PUBLISHABLE_KEY?.trim();
  return normalizeDesktopAccountConnection({
    url: env.DENTAYA_RUNTIME_SUPABASE_URL,
    key: publishable || env.DENTAYA_RUNTIME_SUPABASE_ANON_KEY,
    kind: publishable ? 'publishable' : 'anon',
  });
}

function readDesktopAccountBootstrap(): DesktopAccountConnection | null {
  const json = document.getElementById(desktopAccountBootstrapId)?.textContent;
  if (!json) return null;
  try { return normalizeDesktopAccountConnection(JSON.parse(json)); }
  catch { return null; }
}

export function getPublicConnection() {
  const builtInConnection = readBuiltInConnection();
  if (builtInConnection.isConfigured) return builtInConnection;
  const runtime = typeof document === 'undefined' ? readRuntimeDesktopAccountConnection() : readDesktopAccountBootstrap();
  if (!runtime) return builtInConnection;
  return resolvePublicConnection({
    url: runtime.url,
    ...(runtime.kind === 'publishable' ? {publishableKey:runtime.key} : {anonKey:runtime.key}),
  });
}

export function desktopAccountBootstrapJson() {
  if (readBuiltInConnection().isConfigured) return null;
  const runtime = readRuntimeDesktopAccountConnection();
  return runtime ? JSON.stringify(runtime).replace(/</g, '\\u003c') : null;
}

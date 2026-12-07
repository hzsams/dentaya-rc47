import { createClient } from "@supabase/supabase-js";
import { desktopAccountBootstrapId, getPublicConnection } from './public-connection';
import { desktopAccountFetch } from './desktop-account-fetch';
import { DENTAYA_RELEASE } from './release';

const connection = getPublicConnection();

export const supabaseConfiguration = Object.freeze({
  isConfigured: connection.isConfigured,
  status: connection.status,
  url: connection.url,
  keySource: connection.keySource,
});

// A valid local URL keeps static builds deterministic when release secrets are
// intentionally absent. AppRuntime surfaces a clear setup notice in that case.
const supabaseUrl = connection.clientUrl;
const supabaseKey = connection.clientKey;
const browser = typeof window !== "undefined";
const nativeAccountRequest = browser && document.getElementById(desktopAccountBootstrapId)
  ? window.dentayaDesktop?.requestAccount : undefined;
const accountFetch = nativeAccountRequest ? desktopAccountFetch(supabaseUrl,nativeAccountRequest) : undefined;
const normalKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const windowPreferenceKey = `dentaya:window-auth:${normalKey}`;
const onRecoveryRoute = browser && window.location.pathname === '/auth/recovery';

function getWindowStorage() {
  if (!browser) return undefined;
  try { return window.sessionStorage; } catch { return undefined; }
}

const windowStorage = getWindowStorage();

function readWindowScope() {
  try {
    const scope = windowStorage?.getItem(windowPreferenceKey);
    return scope && /^[a-f0-9]{32}$/.test(scope) ? scope : null;
  } catch { return null; }
}

function newWindowScope() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function scopedKey(scope: string) {
  return `${normalKey}-window-${scope}`;
}

function connect(scope: string | null, primary: boolean) {
  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: browser && primary,
      detectSessionInUrl: browser && primary,
      persistSession: browser && (!scope || Boolean(windowStorage)),
      ...(scope ? { storageKey: scopedKey(scope), storage: windowStorage } : {}),
    },
    global: { headers: { 'X-Client-Info': `dentaya-production-rc/${DENTAYA_RELEASE.version}` }, ...(accountFetch ? {fetch:accountFetch} : {}) },
  });
}

const storedWindowScope = readWindowScope();
// A recovery link is an authenticated session. Give it an isolated storage
// and BroadcastChannel key before the SDK consumes the URL callback.
const initialScope = onRecoveryRoute ? newWindowScope() : storedWindowScope;
export const supabase = connect(initialScope, true);

let recoveryAccount: string | null = null;
if (onRecoveryRoute) supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') recoveryAccount = session?.user.id ?? null;
  if (event === 'SIGNED_OUT') recoveryAccount = null;
});

export function getPasswordRecoveryAccount() { return recoveryAccount; }
export function isWindowScopedSession() { return Boolean(storedWindowScope); }

/** Authenticate in the chosen storage scope before a full navigation to the workspace. */
export async function signInWithSessionPreference(email: string, password: string, remember: boolean) {
  if (!remember && !windowStorage) throw Error('Window storage unavailable');
  const scope = remember ? null : storedWindowScope ?? newWindowScope();
  const auth = scope === initialScope ? supabase.auth : connect(scope, false).auth;
  try {
    const result = await auth.signInWithPassword({ email, password });
    if (result.data.session) {
      if (scope) windowStorage?.setItem(windowPreferenceKey, scope);
      else {
        windowStorage?.removeItem(windowPreferenceKey);
        if (storedWindowScope) windowStorage?.removeItem(scopedKey(storedWindowScope));
      }
    }
    return result;
  } finally {
    if (auth !== supabase.auth) await auth.dispose();
  }
}

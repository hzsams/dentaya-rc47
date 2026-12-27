"use client";

import UiNode from '@/lib/i18n/UiNode';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BrandLogo } from '@/app/BrandLogo';
import { LanguageSelect } from '@/app/LanguageSettings';
import CadIcon from '@/app/design/CadIcon';
import { useTranslation } from '@/lib/i18n';
import { authText } from '@/lib/i18n/auth';
import Link from '@/lib/i18n/UiLink';
import { DENTAYA_RELEASE } from '@/lib/release';
import { getPasswordRecoveryAccount, signInWithSessionPreference, supabase, supabaseConfiguration } from '@/lib/supabase';
import './auth-workspace.css';

type AuthMode = 'login' | 'register' | 'recovery';
type AuthAction = AuthMode | 'request';
type AuthCopy = ReturnType<typeof authText>;
type Feedback = keyof AuthCopy;
const workspace = '/workspace-entry';

function feedbackFor(error: unknown): Feedback {
  if (!error || typeof error !== 'object') return 'retry';
  if ('status' in error && error.status === 429) return 'tooManyAttempts';
  const code = 'code' in error ? error.code : undefined;
  if (code === 'invalid_credentials') return 'invalidCredentials';
  if (code === 'email_not_confirmed') return 'confirmEmail';
  if (code === 'weak_password') return 'weakPassword';
  if (code === 'signup_disabled') return 'signupDisabled';
  if ('name' in error && error.name === 'AuthRetryableFetchError') {
    if (!('status' in error) || error.status === 0) return 'networkError';
    if ('message' in error && typeof error.message === 'string') {
      if (/^error sending (?:a )?confirmation (?:email|mail)\b/i.test(error.message)) return 'accountMailError';
      if (/^database error saving new user\b/i.test(error.message)) return 'accountStoreError';
    }
    return 'accountServerError';
  }
  return 'retry';
}

export default function LaunchPage({ mode = 'login' }: { mode?: AuthMode }) {
  const { locale, t } = useTranslation();
  const copy = authText(locale);
  const label = (key: Feedback) => {
    const source = authText('tr')[key];
    const translated = t(source);
    return translated === source ? copy[key] : translated;
  };
  const titleId = useId();
  const [requestedReset, setRequestedReset] = useState(false);
  const [emailDraft, setEmailDraft] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Feedback | null>(null);
  const [complete, setComplete] = useState<Feedback | null>(null);
  const [recovery, setRecovery] = useState<'checking' | 'ready' | 'invalid'>('checking');
  const inFlight = useRef(false);
  const action: AuthAction = mode === 'login' && requestedReset ? 'request' : mode;
  const configured = supabaseConfiguration.isConfigured;

  useEffect(() => {
    if (mode !== 'recovery' || !configured) return;
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' && session) setRecovery('ready');
      if (event === 'SIGNED_OUT') setRecovery('invalid');
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setRecovery(data.session?.user.id && data.session.user.id === getPasswordRecoveryAccount() ? 'ready' : 'invalid');
    }).catch(() => { if (active) setRecovery('invalid'); });
    return () => { active = false; subscription.unsubscribe(); };
  }, [mode, configured]);

  function showRequest(value: boolean) {
    setRequestedReset(value);
    setFailed(null);
    setComplete(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !configured || action === 'recovery' && recovery !== 'ready') return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const name = String(data.get('name') ?? '').trim();
    setFailed(null);
    if ((action === 'register' || action === 'recovery') && password !== data.get('confirm')) {
      setFailed('passwordMismatch');
      return;
    }
    if (action === 'register' && [...name].length < 2) {
      setFailed('invalidName');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      if (action === 'request') {
        const result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/recovery` });
        if (result.error) throw result.error;
        setComplete('resetSent');
      } else if (action === 'login') {
        const result = await signInWithSessionPreference(email, password, remember);
        if (result.error || !result.data.session) throw result.error ?? Error('Missing session');
        location.replace(workspace);
      } else if (action === 'register') {
        const result = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}${workspace}`, data: { full_name: name } } });
        if (result.error) throw result.error;
        if (result.data.session) location.replace(workspace);
        else setComplete('accountCreated');
      } else {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== getPasswordRecoveryAccount()) {
          setRecovery('invalid');
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setComplete('passwordSaved');
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
    } catch (error) {
      setFailed(feedbackFor(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const canRecover = action !== 'recovery' || recovery === 'ready';
  return <UiNode as="main" translateChildren={false} className="dentaya-auth dentaya-auth--account" data-auth-mode={action} data-account-connection={supabaseConfiguration.status} translate="no">
    <UiNode as="section" translateChildren={false} className="auth-surface" aria-labelledby={titleId}>
      <UiNode as="header" translateChildren={false} className="auth-window-header">
        <UiNode as="span" translateChildren={false} className="auth-login-brand">
          <BrandLogo width={140} height={30} priority/>
        </UiNode>
        <LanguageSelect/>
      </UiNode>
      <UiNode as="div" translateChildren={false} className="auth-dialog-body">
        <UiNode as="h1" translateChildren={false} id={titleId}>{label(action)}</UiNode>
        {!configured && <UiNode as="div" translateChildren={false} className="auth-feedback" role="status">
          <UiNode as="strong" translateChildren={false}>{label(supabaseConfiguration.status === 'invalid' ? 'serviceMisconfigured' : 'serviceUnavailable')}</UiNode>
          <UiNode as="p" translateChildren={false} className="auth-setup-detail">{label('serviceSetup')}</UiNode>
        </UiNode>}
        {complete ? <UiNode as="p" translateChildren={false} className="auth-feedback" role="status">{label(complete)}</UiNode> : canRecover ?
          <UiNode as="form" translateChildren={false} key={action} aria-busy={busy} onSubmit={submit} onKeyDown={event=>{
            if(action==='request' && event.key==='Escape' && !event.nativeEvent.isComposing && !busy) {
              event.preventDefault();
              showRequest(false);
            }
          }}>
            <UiNode as="fieldset" translateChildren={false} disabled={busy || !configured}>
              {action === 'register' && <UiNode as="label" translateChildren={false} className="auth-field"><UiNode as="span" translateChildren={false}>{label('name')}</UiNode><UiNode as="input" translateChildren={false} name="name" autoComplete="name" required minLength={2} maxLength={100}/></UiNode>}
              {action !== 'recovery' && <UiNode as="label" translateChildren={false} className="auth-field"><UiNode as="span" translateChildren={false}>{label('email')}</UiNode><UiNode as="input" translateChildren={false} name="email" type="email" dir="auto" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete={action==='login'?'username':'email'} required maxLength={254} value={emailDraft} onChange={event => setEmailDraft(event.currentTarget.value)}/></UiNode>}
              {action !== 'request' && <PasswordField name="password" label={label(action === 'recovery' ? 'newPassword' : 'password')}
                show={label('show')} hide={label('hide')} newPassword={action !== 'login'}/>}
              {(action === 'register' || action === 'recovery') && <PasswordField name="confirm" label={label('confirm')}
                show={label('show')} hide={label('hide')} newPassword/>}
              {action === 'login' && <UiNode as="div" translateChildren={false} className="auth-options">
                <UiNode as="label" translateChildren={false}><UiNode as="input" translateChildren={false} type="checkbox" checked={remember} onChange={event => setRemember(event.currentTarget.checked)}/>{label('remember')}</UiNode>
                <UiNode as="button" translateChildren={false} type="button" className="auth-text-button" onClick={() => showRequest(true)}>{label('forgot')}</UiNode>
              </UiNode>}
              {failed && <UiNode as="p" translateChildren={false} className="auth-feedback auth-feedback--error" role="alert">{label(failed)}</UiNode>}
              <UiNode as="button" translateChildren={false} className="auth-submit" type="submit" disabled={!configured}>
                {label(busy ? 'connecting' : action === 'request' ? 'sendRecovery' : action === 'recovery' ? 'savePassword' : action)}
              </UiNode>
            </UiNode>
          </UiNode> : configured && <UiNode as="p" translateChildren={false} className="auth-feedback" role="status">{label(recovery === 'checking' ? 'connecting' : 'invalidRecovery')}</UiNode>}
        <UiNode as="nav" translateChildren={false} className="auth-alternates" aria-label={label('login')} inert={busy}>
          {action === 'login' && <UiNode as="span" translateChildren={false}>{label('newAccount')} <Link href="/register">{label('register')}</Link></UiNode>}
          {action === 'register' && <UiNode as="span" translateChildren={false}>{label('hasAccount')} <Link href="/login">{label('login')}</Link></UiNode>}
          {action === 'request' && <UiNode as="button" translateChildren={false} type="button" className="auth-text-button" onClick={() => showRequest(false)}>{label('back')}</UiNode>}
          {action === 'recovery' && <UiNode as="a" translateChildren={false} href="/login">{label('back')}</UiNode>}
        </UiNode>
      </UiNode>
      <UiNode as="footer" translateChildren={false} className="auth-window-footer" inert={busy}>
        <UiNode as="small" translateChildren={false} translate="no">DentAYA {DENTAYA_RELEASE.version}</UiNode>
      </UiNode>
    </UiNode>
  </UiNode>;
}

function PasswordField({ name, label, show, hide, newPassword }: { name: string; label: string; show: string; hide: string; newPassword: boolean }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <UiNode as="div" translateChildren={false} className="auth-field">
    <UiNode as="label" translateChildren={false} htmlFor={id}>{label}</UiNode>
    <UiNode as="div" translateChildren={false} className="auth-password">
      <UiNode as="input" translateChildren={false} id={id} name={name} type={visible ? 'text' : 'password'} dir="ltr" autoComplete={newPassword ? 'new-password' : 'current-password'} required minLength={newPassword ? 6 : undefined}/>
      <UiNode as="button" translateChildren={false} type="button" aria-label={visible ? hide : show} aria-pressed={visible} aria-controls={id} onClick={() => setVisible(value => !value)}>
        <CadIcon name={visible ? 'eye-off' : 'eye'} size={18}/>
      </UiNode>
    </UiNode>
  </UiNode>;
}

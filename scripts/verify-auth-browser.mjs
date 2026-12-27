import assert from 'node:assert/strict';
import path from 'node:path';
import net from 'node:net';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = await new Promise((resolve,reject) => {
  const listener = net.createServer().once('error',reject).listen(0,'127.0.0.1',()=>{
    const address = listener.address();
    listener.close(error => error ? reject(error) : resolve(address.port));
  });
});
const base = `http://127.0.0.1:${port}`;
const evidence = process.env.DENTAYA_AUTH_EVIDENCE;
const useStandalone = process.env.DENTAYA_AUTH_SERVER === 'standalone';
if (evidence) await mkdir(evidence,{recursive:true});
const backend = 'http://127.0.0.1:54321';
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const account = { id: '00000000-0000-4000-8000-000000000001', email: 'account@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const password = 'Fixture-Password-42';
const inviteToken = 'a'.repeat(48);
const academicId = '00000000-0000-4000-8000-000000000021';
const courierId = '00000000-0000-4000-8000-000000000022';
const laboratoryId = '00000000-0000-4000-8000-000000000020';
const caseId = '00000000-0000-4000-8000-000000000042';
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = `${encoded({ alg: 'HS256', typ: 'JWT' })}.${encoded({ sub: account.id, aud: 'authenticated', exp: expiresAt })}.synthetic`;
const refreshToken = 'synthetic-refresh-token';
const writes = [], errors = [];

async function installFixture(context, { courier = false, stallLogout = false } = {}) {
  let joined = false;
  let laboratoryRole = null;
  await context.route(`${backend}/**`, async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const { pathname } = url;
    let status = 200, body = [];
    if (method === 'OPTIONS') body = {};
    else if (pathname.endsWith('/token') && url.searchParams.get('grant_type') === 'password') {
      const data = request.postDataJSON();
      writes.push({ action: 'login', data });
      if (data.password !== password) { status = 400; body = { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }; }
      else body = { access_token: token, expires_in: 3600, expires_at: expiresAt, refresh_token: refreshToken, token_type: 'bearer', user: account };
    } else if (pathname.endsWith('/signup') || pathname.endsWith('/recover')) {
      writes.push({ action: pathname.split('/').at(-1), redirect: url.searchParams.get('redirect_to'), data: request.postDataJSON() });
      body = pathname.endsWith('/signup') ? account : {};
    } else if (pathname.endsWith('/user')) {
      if (method === 'PUT') writes.push({ action: 'password', data: request.postDataJSON() });
      body = account;
    } else if (pathname.endsWith('/logout')) {
      if (stallLogout) return;
      body = {};
    } else if (pathname.endsWith('/dentaya_accept_team_invite')) {
      const data = request.postDataJSON();
      assert.equal(data.p_token, inviteToken);
      assert.equal(request.headers().authorization, 'Bearer ' + token);
      writes.push({ action: 'invite' });
      joined = true;
      body = { organization_id: academicId, organization_name: 'Eğitim Kurumu', role: 'viewer', already_accepted: false };
    } else if (courier && pathname.endsWith('/memberships')) {
      body = [{ organization_id: courierId, user_id: account.id, role: 'courier', status: 'active' }];
    } else if (courier && pathname.endsWith('/organizations')) {
      body = [{ id: courierId, name: 'Kurye Test Kurumu', org_type: 'courier' }];
    } else if (joined && pathname.endsWith('/memberships')) {
      body = [{ organization_id: academicId, user_id: account.id, role: 'viewer', status: 'active' }];
      if (laboratoryRole) body.unshift({ organization_id: laboratoryId, user_id: account.id, role: laboratoryRole, status: 'active' });
      if (url.searchParams.has('organization_id')) body = body.filter(row => `eq.${row.organization_id}` === url.searchParams.get('organization_id'));
    } else if (joined && pathname.endsWith('/organizations')) {
      body = [{ id: academicId, name: 'Eğitim Kurumu', org_type: 'academic' }];
      if (laboratoryRole) body.unshift({ id: laboratoryId, name: 'Fixture Laboratuvarı', org_type: 'laboratory', demo_mode: false });
      if (url.searchParams.get('id')?.startsWith('eq.')) body = body.filter(row => `eq.${row.id}` === url.searchParams.get('id'));
    } else if (laboratoryRole && pathname.endsWith('/cases')) {
      body = [{ id: caseId, case_number: 'FIXTURE-042', patient_id: account.id, clinic_org_id: academicId, lab_org_id: laboratoryId,
        patient_reference: 'TEST', title: 'Fixture restorasyonu', case_type: 'crown', priority: 'normal', status: 'design',
        tooth_codes: ['11'], created_at: account.created_at, updated_at: account.created_at }];
    }
    if (request.headers().accept?.includes('application/vnd.pgrst.object+json') && Array.isArray(body)) body = body[0] ?? null;
    await route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'X-Supabase-Api-Version', 'X-Supabase-Api-Version': '2024-01-01' } });
  });
  await context.addInitScript(origin => {
    if (location.origin !== origin || window.top !== window) return;
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal{visibility:hidden!important}';
      document.head.appendChild(style);
    });
    localStorage.setItem('dentaya:experience:v1', JSON.stringify({ motion: 'reduced' }));
  }, base);
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  return role => { laboratoryRole = role; };
}

async function browserStorage(page) {
  return page.evaluate(() => ({
    retained: Boolean(localStorage.getItem('sb-127-auth-token')),
    windowSession: Object.keys(sessionStorage).some(key => key.startsWith('sb-127-auth-token-window-')),
  }));
}

async function signIn(page, { value = password, remember = false } = {}) {
  const auth = page.locator('main.dentaya-auth');
  await auth.getByLabel('E-posta', { exact: true }).fill(account.email);
  await auth.getByLabel('Şifre', { exact: true }).fill(value);
  if (remember) await auth.getByLabel('Beni hatırla', { exact: true }).check();
  await auth.getByRole('button', { name: 'Giriş yap', exact: true }).click();
}

async function verifyCourierSignOut(browser) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await installFixture(context, { courier: true, stallLogout: true });
  await context.addInitScript(origin => {
    if (location.origin !== origin || window.top !== window) return;
    window.dentayaDesktop = { bindWorkspace: async input => {
      sessionStorage.setItem('fixture-bound-workspace', input?.organizationId ?? 'none');
      return { ok: true };
    } };
  }, base);
  try {
    const courier = await context.newPage();
    await courier.goto(`${base}/login`);
    await signIn(courier, { remember: true });
    await courier.waitForURL('**/logistics');
    const signOut = page => page.locator('.desktop-titlebar').getByRole('button', { name: 'Oturumu kapat', exact: true });
    await signOut(courier).waitFor();
    const sharedSession = await context.newPage();
    await sharedSession.goto(`${base}/logistics`);
    await signOut(sharedSession).waitFor();
    const isolatedSession = await context.newPage();
    await isolatedSession.goto(`${base}/login`);
    await signIn(isolatedSession);
    await isolatedSession.waitForURL('**/logistics');
    await signOut(isolatedSession).waitFor();
    assert.deepEqual(await browserStorage(isolatedSession), { retained: true, windowSession: true });

    await signOut(isolatedSession).click();
    await isolatedSession.waitForURL('**/login', { timeout: 8000 });
    assert.deepEqual(await browserStorage(isolatedSession), { retained: true, windowSession: false });
    await isolatedSession.goto(`${base}/logistics`);
    await isolatedSession.waitForURL('**/login');
    assert.ok(await signOut(courier).isVisible(), 'Closing a window-only session preserves the remembered session');

    const logout = courier.waitForRequest(request => request.url().startsWith(`${backend}/auth/v1/logout`));
    await signOut(courier).click();
    assert.equal(new URL((await logout).url()).searchParams.get('scope'), 'local');
    await courier.getByRole('status').filter({ hasText: 'Oturum kapatılıyor…' }).waitFor();
    assert.equal(await courier.locator('.desktop-titlebar').count(), 0, 'Hide private workspace immediately');
    assert.equal(await courier.evaluate(() => sessionStorage.getItem('fixture-bound-workspace')), 'none');
    await courier.waitForURL('**/login', { timeout: 8000 });
    await sharedSession.waitForURL('**/login', { timeout: 8000 });
    assert.deepEqual(await browserStorage(courier), { retained: false, windowSession: false });
    await courier.goto(`${base}/logistics`);
    await courier.waitForURL('**/login');
    assert.equal(await courier.locator('.desktop-titlebar').count(), 0);
  } finally {
    await context.close();
  }
}

let server, browser, serverExit = null, nextLog = '';
try {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEXT_PUBLIC_SUPABASE_')));
  const args = useStandalone
    ? ['.next/standalone/server.js']
    : ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)];
  const env = useStandalone
    ? { ...baseEnv, HOSTNAME:'127.0.0.1', PORT:String(port), NEXT_TELEMETRY_DISABLED:'1' }
    : { ...baseEnv, NEXT_TELEMETRY_DISABLED:'1', NEXT_PUBLIC_SUPABASE_URL:backend, NEXT_PUBLIC_SUPABASE_ANON_KEY:'dentaya-auth-fixture' };
  server = spawn(process.execPath, args, { cwd:root, env, stdio:['ignore','pipe','pipe'] });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { nextLog = (nextLog + data).slice(-20000); });
  server.on('exit', code => { serverExit = code ?? 1; });
  let started = false;
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    if (serverExit !== null) throw Error(nextLog);
    try { if ((await fetch(`${base}/login`, { signal: AbortSignal.timeout(5000) })).ok) { started = true; break; } } catch { /* Wait for Next to start. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(started, 'Auth server must start');
  const health=await fetch(`${base}/api/health`);
  assert.equal(health.status,200,'Server must have the same account configuration as the renderer');
  browser = await chromium.launch({ headless: true, ...(process.env.DENTAYA_CHROMIUM_PATH ? { executablePath: process.env.DENTAYA_CHROMIUM_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  await verifyCourierSignOut(browser);
  console.log('PASS: courier sign-out with stalled Auth, protected workspace re-entry, native binding release, and shared versus window-only session isolation.');
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await installFixture(context);
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  const auth = page.locator('main.dentaya-auth');
  await auth.getByRole('heading', { name: 'Giriş yap', exact: true }).waitFor();
  assert.equal(await page.locator('.desktop-titlebar').count(), 0);
  assert.equal(await auth.locator('form').getByRole('link', { name: 'Demoyu aç', exact: true }).count(), 0);
  assert.equal(await auth.locator('a[href="/demo"]').count(), 0);
  await auth.locator('.language-select select').selectOption('en');
  await auth.getByRole('heading', { name: /^sign in$/i }).waitFor();
  await auth.locator('.language-select select').selectOption('tr');
  await auth.getByRole('heading', { name: 'Giriş yap', exact: true }).waitFor();
  const activeLogo = auth.locator('.auth-login-brand img:visible');
  await activeLogo.evaluate(image => image.decode());
  for (const viewport of [{width:3840,height:2160}, {width:2560,height:1440}, { width: 1920, height: 1080 }, { width: 534, height: 611 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(viewport);
    const logo = await activeLogo.boundingBox();
    assert.ok(logo && logo.width >= 16 && logo.height >= 16, 'The chosen brand renders on the active theme');
    const login = await auth.locator('.auth-surface').boundingBox();
    const submit = await auth.getByRole('button', { name: 'Giriş yap', exact: true }).boundingBox();
    assert.ok(login && login.x >= 0 && login.x + login.width <= viewport.width && login.y >= 0 && login.y + login.height <= viewport.height,
      `Login frame must fit ${viewport.width} × ${viewport.height}`);
    assert.ok(submit && submit.y + submit.height <= viewport.height, 'Sign-in button must fit without scrolling');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Login must not scroll horizontally');
    if (evidence && viewport.width === 1920) await page.screenshot({ path: path.join(evidence, 'DentAYA-RC65-Giris.png') });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  const passwordInput = auth.getByLabel('Şifre', { exact: true });
  assert.equal(await passwordInput.getAttribute('type'), 'password');
  await auth.getByRole('button', { name: 'Şifreyi göster', exact: true }).click();
  assert.equal(await passwordInput.getAttribute('type'), 'text');
  await auth.getByRole('button', { name: 'Şifreyi gizle', exact: true }).click();
  assert.equal(await passwordInput.getAttribute('type'), 'password');
  await signIn(page, { value: 'incorrect-password' });
  await auth.getByRole('alert').waitFor();
  assert.match(await auth.getByRole('alert').innerText(), /E-posta ve şifreni kontrol et\./, `Sign-in error; mock password requests=${writes.filter(write=>write.action==='login').length}`);
  assert.deepEqual(await browserStorage(page), { retained: false, windowSession: false });
  await signIn(page);
  await page.waitForURL('**/workspace-entry');
  await page.locator('.dy-workspace-dialog').waitFor();
  assert.deepEqual(await browserStorage(page), { retained: false, windowSession: true });
  await page.reload();
  await page.locator('.dy-workspace-dialog').waitFor();
  const sibling = await context.newPage();
  await sibling.goto(`${base}/workspace-entry`);
  await sibling.waitForURL('**/login');
  assert.deepEqual(await browserStorage(sibling), { retained: false, windowSession: false });
  await context.close();

  const retained = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await installFixture(retained);
  const alternate = await retained.newPage();
  await alternate.goto(`${base}/login`);
  await signIn(alternate, { remember: true });
  await alternate.waitForURL('**/workspace-entry');
  assert.deepEqual(await browserStorage(alternate), { retained: true, windowSession: false });
  await alternate.goto(`${base}/auth/recovery`);
  await alternate.getByRole('status').filter({ hasText: 'Bağlantının süresi dolmuş veya bağlantı eksik.' }).waitFor();
  assert.equal(await alternate.locator('main.dentaya-auth input[name=password]').count(), 0);
  assert.deepEqual(await browserStorage(alternate), { retained: true, windowSession: false });
  await retained.close();

  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const setLaboratoryRole = await installFixture(fresh);
  const accountPage = await fresh.newPage();
  await accountPage.goto(`${base}/register`);
  const register = accountPage.locator('main.dentaya-auth');
  await register.getByRole('heading', { name: 'Hesap oluştur', exact: true }).waitFor();
  assert.equal(await register.getAttribute('data-account-connection'),'configured');
  assert.ok(await register.getByRole('button',{name:'Hesap oluştur',exact:true}).isEnabled());
  if (evidence) await accountPage.screenshot({path:path.join(evidence,'DentAYA-RC65-Kayit.png')});
  await register.getByLabel('Ad soyad', { exact: true }).fill('Fixture User');
  await register.getByLabel('E-posta', { exact: true }).fill(account.email);
  await register.getByLabel('Şifre', { exact: true }).fill(password);
  await register.getByLabel('Şifreyi doğrula', { exact: true }).fill('Different-Password');
  await register.getByRole('button', { name: 'Hesap oluştur', exact: true }).click();
  await register.getByRole('alert').filter({ hasText: 'Şifreler aynı olmalı.' }).waitFor();
  assert.ok(!writes.some(item => item.action === 'signup'));
  await register.getByLabel('Şifreyi doğrula', { exact: true }).fill(password);
  await register.getByRole('button', { name: 'Hesap oluştur', exact: true }).click();
  await register.getByRole('status').filter({ hasText: 'Hesabını doğrulamak için gelen kutunu kontrol et.' }).waitFor();
  const signup = writes.find(item => item.action === 'signup');
  assert.equal(signup.redirect, `${base}/workspace-entry`);
  assert.equal(signup.data.data.full_name, 'Fixture User');
  await register.getByRole('link', { name: 'Giriş yap', exact: true }).click();
  await register.getByLabel('E-posta', { exact: true }).fill(account.email);
  await register.getByRole('button', { name: 'Şifremi unuttum', exact: true }).click();
  await register.getByRole('heading', { name: 'Şifreni sıfırla', exact: true }).waitFor();
  assert.equal(await register.getByLabel('E-posta', { exact: true }).inputValue(), account.email);
  await register.getByRole('button', { name: 'Bağlantı gönder', exact: true }).click();
  await register.getByRole('status').filter({ hasText: 'Adres kayıtlıysa şifre sıfırlama bağlantısı e-postayla gönderilir.' }).waitFor();
  const recover = writes.find(item => item.action === 'recover');
  assert.equal(recover.redirect, `${base}/auth/recovery`);
  assert.equal(recover.data.email, account.email);
  const fragment = new URLSearchParams({ access_token: token, refresh_token: refreshToken, expires_in: '3600', expires_at: String(expiresAt), token_type: 'bearer', type: 'recovery' });
  await accountPage.goto(`${base}/auth/recovery#${fragment}`);
  await register.getByLabel('Yeni şifre', { exact: true }).fill(password);
  await register.getByLabel('Şifreyi doğrula', { exact: true }).fill(password);
  assert.equal((await browserStorage(accountPage)).retained, false, 'A mail recovery session must not be persisted');
  await register.getByRole('button', { name: 'Şifreyi kaydet', exact: true }).click();
  await register.getByRole('status').filter({ hasText: 'Şifren güncellendi. Yeni şifrenle giriş yap.' }).waitFor();
  assert.equal(writes.filter(item => item.action === 'password').length, 1);
  assert.equal(await register.evaluate(node => node.scrollWidth <= document.documentElement.clientWidth), true);
  await accountPage.goto(`${base}/invite?token=${inviteToken}`);
  await accountPage.getByRole('link', { name: 'Giriş / Hesap Oluştur' }).click();
  await accountPage.waitForURL('**/login');
  assert.equal(await accountPage.evaluate(() => sessionStorage.getItem('dentaya:pending-team-invite')), inviteToken);
  assert.equal(await accountPage.evaluate(() => localStorage.getItem('dentaya:pending-team-invite')), null);

  await signIn(accountPage);
  await accountPage.waitForURL('**/invite');
  await accountPage.getByRole('button', { name: 'Daveti Kabul Et' }).click();
  await accountPage.getByRole('button', { name: 'Çalışma Alanını Aç' }).click();
  await accountPage.waitForURL('**/academic');
  await accountPage.getByRole('heading', { name: 'Akademik Ana Sayfa' }).waitFor();
  assert.equal(writes.filter(item => item.action === 'invite').length, 1);
  assert.equal(await accountPage.evaluate(() => sessionStorage.getItem('dentaya:pending-team-invite')), null);
  if (evidence) {
    await accountPage.setViewportSize({ width: 1440, height: 1000 });
    await accountPage.screenshot({ path: path.join(evidence, 'academic-home.png') });
  }
  setLaboratoryRole('viewer');
  await accountPage.goto(`${base}/start`);
  await accountPage.getByRole('heading', { name: 'Akademik başlangıç yolu' }).waitFor();
  assert.equal(await accountPage.locator('main a[href="/training"]').count(), 1);
  assert.equal(await accountPage.locator('main a[href="/cases"], main a[href="/scan-studio"], main a[href="/pilot-check"]').count(), 0);
  await accountPage.goto(`${base}/workspace-entry?choose=1`);
  await accountPage.getByRole('button', { name: /Fixture Laboratuvarı/ }).click();
  await accountPage.waitForURL('**/lab-home');
  await accountPage.goto(`${base}/start`);
  await accountPage.getByRole('heading', { name: 'Laboratuvar başlangıç yolu' }).waitFor();
  assert.equal(await accountPage.locator('main a[href="/design"]').count(), 0);
  for (const [role, expected] of [['viewer', 0], ['technician', 1]]) {
    setLaboratoryRole(role);
    await accountPage.goto(`${base}/cases`);
    await accountPage.locator('.cases-header h1').waitFor();
    assert.equal(await accountPage.locator('#workspace-module-links a[href="/design"]').count(), expected);
    await accountPage.goto(`${base}/cases/${caseId}?tab=cad`);
    await accountPage.getByText('CAD & klinik onayı', { exact: true }).waitFor();
    const designLink = `main a[href="/design?case=${caseId}"]`;
    assert.equal(await accountPage.locator(designLink).count(), expected);
    await accountPage.getByRole('button', { name: 'Taramalar', exact: true }).click();
    await accountPage.getByText('Vaka taramaları', { exact: true }).waitFor();
    assert.equal(await accountPage.locator(designLink).count(), expected);
  }
  assert.deepEqual(errors, []);
  console.log('PASS: independent sign-in and registration, locale and password toggle, per-window session isolation, remembered session, protected reset, invite-to-academic-home handoff, multi-workspace guides and role-scoped case CAD links. Synthetic Supabase API; no live accounts.');
} catch (error) {
  console.error(error);
  if (nextLog) console.error(nextLog);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
}

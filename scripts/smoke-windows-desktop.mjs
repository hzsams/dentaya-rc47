import assert from 'node:assert/strict';
import {spawn, execFile} from 'node:child_process';
import * as fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {desktopCourierFixture, desktopSignupFixture, prepareRecoveredAccountFixture} from './desktop-smoke-account-fixture.mjs';

const exec = promisify(execFile);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
  const {port} = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export function desktopSmokeEnvironment(profile, source = process.env) {
  const env = {...source};
  for (const key of Object.keys(env)) {
    if (/^(APPDATA|LOCALAPPDATA|ELECTRON_RUN_AS_NODE|DENTAYA_URL|DENTAYA_DESKTOP_BOOT_ID|DENTAYA_RUNTIME_SUPABASE_.*|AYA_.*|OLLAMA_.*|NEXT_PUBLIC_SUPABASE_.*|SUPABASE_.*)$/i.test(key)) delete env[key];
  }
  return {...env, APPDATA: path.join(profile, 'appdata'), LOCALAPPDATA: path.join(profile, 'localappdata')};
}

export class CdpClient {
  constructor(socket, timeoutMs = 15000) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    this.nextId = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.documents = [];
    socket.addEventListener('message', event => {
      let message;
      try {message = JSON.parse(String(event.data));} catch {return;}
      if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params?.exceptionDetails;
        this.exceptions.push(detail?.exception?.description || detail?.text || 'Renderer exception');
      }
      if (message.method === 'Network.responseReceived' && message.params?.type === 'Document') {
        const {response, loaderId} = message.params;
        this.documents.push({url: response.url, status: response.status, loaderId});
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(`CDP ${pending.method}: ${message.error.message}`));
      else pending.resolve(message.result || {});
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {clearTimeout(pending.timer); pending.reject(new Error('Desktop debugging connection closed.'));}
      this.pending.clear();
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {socket.close(); reject(new Error('Desktop debugging connection timed out.'));}, 15000);
      socket.addEventListener('open', () => {clearTimeout(timer); resolve();}, {once: true});
      socket.addEventListener('error', () => {clearTimeout(timer); reject(new Error('Desktop debugging connection failed.'));}, {once: true});
    });
    return new CdpClient(socket);
  }

  call(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {this.pending.delete(id); reject(new Error(`CDP ${method} timed out.`));}, this.timeoutMs);
      this.pending.set(id, {resolve, reject, timer, method});
      this.socket.send(JSON.stringify({id, method, params}));
    });
  }

  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }

  close() {this.socket.close();}
}

export function assertAccountMode(accountMode) {
  assert.ok(['offline', 'connected', 'recovered'].includes(accountMode), 'Desktop smoke account mode must be offline, connected, or recovered.');
}

export function validateRouteSnapshot(route, snapshot, accountMode = 'offline') {
  assertAccountMode(accountMode);
  assert.equal(snapshot.origin, 'http://127.0.0.1:3210', `${route}: packaged loopback origin`);
  assert.equal(snapshot.ready, 'complete', `${route}: document completed loading`);
  assert.equal(snapshot.bridge, true, `${route}: real preload bridge exists`);
  assert.equal(snapshot.hasNode, false, `${route}: Node.js remains isolated from the renderer`);
  assert.equal(snapshot.hasAuthSession, false, `${route}: no account session was injected`);
  assert.equal(snapshot.bodyLength > 80, true, `${route}: rendered application content exists`);
  assert.equal(snapshot.loading, false, `${route}: loading overlay has finished`);
  if (route === '/workspace') {
    assert.equal(snapshot.pathname, '/login');
    assert.equal(snapshot.hasLogin, true, 'Fresh profile opens the independent sign-in window');
    assert.equal(snapshot.hasWorkspaceNavigation, false, 'No institution navigation is mounted before sign-in');
  } else if (route === '/register') {
    assert.equal(snapshot.pathname, route);
    assert.equal(snapshot.hasRegistration, true, 'Fresh profile opens the registration form');
    assert.equal(snapshot.hasWorkspaceNavigation, false, 'No institution navigation is mounted before registration');
  } else if (route === '/ai') {
    assert.equal(snapshot.pathname, route);
    assert.equal(snapshot.hasAyaComposer, true, 'Guest can access the local AYA composer');
  } else if (route === '/settings') {
    assert.equal(snapshot.pathname, route, 'Guest settings remains accessible without an account');
    assert.equal(snapshot.hasSettingsContent, true, 'Guest local settings rendered its controls');
  } else throw new Error(`Unsupported smoke route: ${route}`);
  if (route === '/workspace' || route === '/register') {
    const configured = accountMode !== 'offline';
    assert.equal(snapshot.accountSubmitPresent, true, `${route}: account submit control exists`);
    assert.equal(snapshot.accountSubmitEnabled, configured, `${route}: account submit availability matches the ${accountMode} build`);
    assert.equal(snapshot.accountConfigurationNotice, !configured, `${route}: account configuration notice matches the ${accountMode} build`);
  }
}

const snapshotExpression = `(() => {
 const auth = document.querySelector('.dentaya-auth');
 const submit = auth?.querySelector('form button[type="submit"]');
 return {
  origin: location.origin, pathname: location.pathname, ready: document.readyState,
  bridge: typeof window.dentayaDesktop?.localAyaStatus === 'function' && typeof window.dentayaDesktop?.localAyaChat === 'function',
  hasNode: typeof window.require !== 'undefined' || typeof window.process !== 'undefined',
  hasAuthSession: Object.keys(localStorage).some(key => /^sb-.*-auth-token$/.test(key) && localStorage.getItem(key) && localStorage.getItem(key) !== 'null'),
  bodyLength: document.body?.innerText.trim().length || 0,
  loading: !!document.querySelector('[data-loading-reading], [data-loading-pending="true"], .dy-loading-surface'),
  hasLogin: !!document.querySelector('form input[name="email"]') && !!document.querySelector('form input[name="password"]'),
  hasRegistration: ['name', 'email', 'password', 'confirm'].every(name => !!auth?.querySelector('form input[name="' + name + '"]')),
  accountSubmitPresent: !!submit,
  accountSubmitEnabled: submit?.matches(':enabled') ?? false,
  accountConfigurationNotice: !!auth?.querySelector('.auth-feedback[role="status"]'),
  hasWorkspaceNavigation: !!document.querySelector('.studio-dock, .desktop-module-menu'),
  hasAyaComposer: !!document.querySelector('#aya-local-message'),
  hasSettingsContent: document.querySelectorAll('.guest-local-settings [role="tab"]').length === 4 && !!document.querySelector('.guest-local-settings [role="tabpanel"]')
 };
})()`;

async function submitAuthForm(client, mode, fields) {
  return client.evaluate(`(() => {
    const form = document.querySelector(${JSON.stringify(`.dentaya-auth[data-auth-mode="${mode}"] form`)});
    if (!form) return false;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of Object.entries(${JSON.stringify(fields)})) {
      const input = form.elements.namedItem(name);
      if (!(input instanceof HTMLInputElement) || input.disabled) return false;
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }
    if (!form.checkValidity()) return false;
    form.requestSubmit(form.querySelector('button[type="submit"]'));
    return true;
  })()`);
}

async function verifyRecoveredRegistration(client, fixture, deadline) {
  const submitted = await submitAuthForm(client, 'register', {...desktopSignupFixture, confirm: desktopSignupFixture.password});
  assert.equal(submitted, true, 'Recovered configuration allows submitting the actual registration form.');

  let result;
  while (Date.now() < deadline) {
    result = await client.evaluate(`(() => {
      const auth = document.querySelector('.dentaya-auth[data-auth-mode="register"]');
      return {
        form: !!auth?.querySelector('form'),
        message: auth?.querySelector('.auth-feedback[role="status"]')?.textContent.trim() ?? '',
        error: auth?.querySelector('.auth-feedback[role="alert"]')?.textContent.trim() ?? '',
      };
    })()`);
    if (result.error || (!result.form && result.message)) break;
    await delay(250);
  }
  assert.equal(result?.error, '', 'Recovered registration produces no visible error.');
  assert.equal(result?.form, false, 'Recovered registration replaces the form with a confirmation.');
  assert.match(result.message, /^(Hesabını doğrulamak için gelen kutunu kontrol et\.|Check your inbox to confirm your account\.)$/, 'Recovered registration reports that email confirmation is required.');
  assert.deepEqual(fixture.calls, {requests: 1, browserPreflights: 0, validRequests: 1}, 'The real renderer submits exactly one valid registration through native transport.');
  return {requests: fixture.calls.requests, browserPreflights: fixture.calls.browserPreflights, confirmationShown: true};
}

async function waitForCourierState(client, expression, accepts, deadline, description) {
  const limit = Math.min(deadline, Date.now() + 40000);
  let value;
  while (Date.now() < limit) {
    try {
      value = await client.evaluate(expression);
      if (accepts(value)) return value;
    } catch (error) {
      if (!/execution context|cannot find context|inspected target navigated/i.test(error.message)) throw error;
    }
    await delay(250);
  }
  assert.fail(`${description}. Last renderer state: ${JSON.stringify(value)}`);
}

async function verifyRecoveredCourier(client, fixture, deadline) {
  const login = await client.call('Page.navigate', {url: 'http://127.0.0.1:3210/login'});
  assert.equal(login.errorText, undefined, 'Courier sign-in opens the packaged login page.');
  // An enabled SSR form is insufficient. The password toggle confirms React is handling real controls.
  await waitForCourierState(client, `(() => {
    const password = document.querySelector('.dentaya-auth[data-auth-mode="login"] input[name="password"]');
    if (!password || document.readyState !== 'complete') return false;
    if (password.type === 'password') password.closest('.auth-password')?.querySelector('button')?.click();
    return password.type === 'text';
  })()`, Boolean, deadline, 'The packaged login form did not become interactive');
  const {email, password} = desktopCourierFixture;
  assert.equal(await submitAuthForm(client, 'login', {email, password}), true, 'The packaged login form submits the synthetic courier credentials.');

  const hasStoredSession = `([localStorage, sessionStorage].some(store => Object.keys(store).some(key =>
    /^sb-.*-auth-token(?:-window-[a-f0-9]{32})?$/.test(key) && !!store.getItem(key) && store.getItem(key) !== 'null')))`;
  const signOutButton = '.desktop-titlebar button[aria-label="Oturumu kapat"], .desktop-titlebar button[aria-label="Sign out"]';
  const courier = await waitForCourierState(client, `(() => {
    const home = document.querySelector('.desktop-shell[data-workspace-type="courier"] main.logistics-page');
    return {
      route: location.pathname,
      authError: document.querySelector('.dentaya-auth [role="alert"]')?.textContent.trim() ?? '',
      authenticated: ${hasStoredSession},
      tracking: Array.from(home?.querySelectorAll('.logistics-table tbody tr th button') ?? [], button => button.textContent.trim()),
      signOut: !!document.querySelector(${JSON.stringify(signOutButton)})?.matches(':enabled'),
      unauthorizedLinks: Array.from(document.querySelectorAll('#workspace-module-links a[href]'), link => link.getAttribute('href')).filter(href =>
        ['/design', '/patients', '/appointments', '/finance', '/logistics?view=dispatch'].includes(href)),
    };
  })()`, value => !!value?.authError || (value?.route === '/logistics' && value.tracking.length > 0), deadline, 'The authenticated courier workspace did not load assigned shipments');
  assert.equal(courier.authError, '', 'Native courier sign-in succeeds.');
  assert.equal(courier.authenticated, true, 'The genuine courier sign-in created a session.');
  assert.deepEqual(courier.tracking, [desktopCourierFixture.tracking], 'Courier table contains the assigned fixture shipment.');
  assert.deepEqual(courier.unauthorizedLinks, [], 'Courier navigation contains only permitted modules.');
  assert.equal(courier.signOut, true, 'The packaged courier titlebar exposes the sign-out control.');
  assert.equal(await client.evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(signOutButton)});
    if (!button?.matches(':enabled')) return false;
    button.click();
    return true;
  })()`), true, 'The packaged courier sign-out control can be activated.');

  const signedOutExpression = `({
    route: location.pathname, ready: document.readyState === 'complete',
    authenticated: ${hasStoredSession}, login: !!document.querySelector('.dentaya-auth[data-auth-mode="login"] button[type="submit"]:enabled'),
    courier: !!document.querySelector('.desktop-shell[data-workspace-type="courier"], main.logistics-page'),
  })`;
  const cleanLogin = value => value?.route === '/login' && value.ready && value.login && !value.authenticated && !value.courier;
  const logout = await waitForCourierState(client, signedOutExpression, cleanLogin, deadline, 'Courier sign-out did not clear the session and return to login');
  const shipmentReads = fixture.courierCalls.shipmentReads;
  const reentry = await client.call('Page.navigate', {url: 'http://127.0.0.1:3210/logistics'});
  assert.equal(reentry.errorText, undefined, 'The protected courier route remains available for access checks after logout.');
  await waitForCourierState(client, signedOutExpression, value => cleanLogin(value) && client.documents.some(item => item.loaderId === reentry.loaderId && new URL(item.url).pathname === '/logistics' && item.status === 200), deadline, 'The courier route did not redirect the signed-out user back to login');
  const {logins, logouts, authority, driverReads, shipmentReads: finalShipmentReads, forbiddenReads, unexpectedWrites} = fixture.courierCalls;
  assert.equal(logins, 1, 'Exactly one valid synthetic courier sign-in reached native Auth.');
  assert.equal(logouts, 1, 'Exactly one scope=local synthetic courier sign-out reached native Auth.');
  assert.equal(fixture.calls.browserPreflights, 0, 'All synthetic Auth ran through native transport.');
  assert.ok(authority > 0, 'The main process checked the courier session with the local workspace authority route.');
  assert.ok(driverReads > 0 && shipmentReads > 0, 'Courier REST reads were filtered to the signed-in driver.');
  assert.equal(finalShipmentReads, shipmentReads, 'The signed-out route could not read shipments.');
  assert.equal(forbiddenReads, 0, 'Courier queried neither patient or case data nor unscoped logistics records.');
  assert.equal(unexpectedWrites, 0, 'No courier workflow changes reached the fixture backend.');
  return {home: courier.route, assignedShipments: courier.tracking.length, nativeAuthorization: true, logout: logout.route, protectedReentryRedirected: true};
}

export async function smokeWindowsDesktop({executable, platform = process.platform, timeoutMs = 150000, accountMode = 'offline'} = {}) {
  assert.equal(platform, 'win32', 'Packaged desktop smoke must run on Windows.');
  assert.equal(typeof WebSocket, 'function', 'Node.js 24 built-in WebSocket is required.');
  assertAccountMode(accountMode);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'dentaya-desktop-smoke-'));
  const userData = path.join(profile, 'user-data');
  let child, client, fixture, processError, processExit, syntheticRegistration, courierWorkspace, logTail = '';
  try {
    await fs.mkdir(userData);
    const debuggingPort = await freePort();
    // The packaged app uses a fixed loopback port. Reject an unrelated listener.
    const probe = net.createServer();
    await new Promise((resolve, reject) => {probe.once('error', reject); probe.listen(3210, '127.0.0.1', resolve);});
    await new Promise(resolve => probe.close(resolve));
    const env = desktopSmokeEnvironment(profile);
    if (accountMode === 'recovered') fixture = await prepareRecoveredAccountFixture(env.LOCALAPPDATA);
    child = spawn(executable, [`--remote-debugging-port=${debuggingPort}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${userData}`, '--no-first-run'], {
      cwd: path.dirname(executable), env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => {logTail = (logTail + data).slice(-12000);});
    child.once('error', error => {processError = error;});
    child.once('exit', (code, signal) => {processExit = {code, signal};});
    const deadline = Date.now() + timeoutMs;
    let target;
    while (Date.now() < deadline) {
      if (processError) throw processError;
      if (processExit) throw new Error(`Packaged desktop exited before ready: ${JSON.stringify(processExit)} ${logTail}`);
      try {
        const response = await fetch(`http://127.0.0.1:${debuggingPort}/json/list`, {signal: AbortSignal.timeout(1500)});
        const targets = await response.json();
        target = targets.find(item => item.type === 'page' && item.url.startsWith('http://127.0.0.1:3210/'));
        if (target?.webSocketDebuggerUrl) break;
      } catch { /* Electron and its packaged server are still starting. */ }
      await delay(250);
    }
    assert.ok(target?.webSocketDebuggerUrl, `Packaged Electron did not expose its application page. ${logTail}`);
    client = await CdpClient.connect(target.webSocketDebuggerUrl);
    await client.call('Page.enable');
    await client.call('Runtime.enable');
    await client.call('Network.enable');
    const routes = [];
    for (const route of ['/workspace', '/register', '/ai', '/settings']) {
      client.documents = [];
      const navigation = await client.call('Page.navigate', {url: `http://127.0.0.1:3210${route}`});
      assert.equal(navigation.errorText, undefined, `${route}: navigation succeeds`);
      let snapshot, validationError;
      const routeDeadline = Math.min(deadline, Date.now() + 45000);
      while (Date.now() < routeDeadline) {
        try {
          assert.ok(client.documents.some(item => item.loaderId === navigation.loaderId && new URL(item.url).pathname === route && item.status === 200), `${route}: packaged server returned the requested document`);
          snapshot = await client.evaluate(snapshotExpression);
          validateRouteSnapshot(route, snapshot, accountMode);
          validationError = null;
          break;
        }
        catch (error) {validationError = error;}
        await delay(250);
      }
      if (validationError) throw validationError;
      assert.ok(snapshot, `${route}: application route became ready`);
      const ipc = await client.evaluate(`window.dentayaDesktop.localAyaStatus().then(value => ({received: !!value && typeof value.ok === 'boolean' && Array.isArray(value.models), managedInstalled: value?.managed?.installed === true, modelCount: value?.models?.length, error: typeof value?.error === 'string' ? value.error : null}))`);
      assert.equal(ipc?.received, true, `${route}: real main-process IPC answered`);
      assert.equal(ipc.managedInstalled, false, `${route}: fresh profile has no bundled model runtime`);
      assert.equal(ipc.modelCount, 0, `${route}: fresh smoke does not claim model inference`);
      const authForm = route === '/workspace' || route === '/register';
      routes.push({requested: route, final: snapshot.pathname, documentReady: true, bridge: true, ipc: true, unauthenticated: true, ...(authForm ? {accountSubmitEnabled: snapshot.accountSubmitEnabled} : {})});
      if (route === '/register' && fixture) syntheticRegistration = await verifyRecoveredRegistration(client, fixture, Math.min(deadline, Date.now() + 30000));
    }
    // A same-origin, unauthenticated health check reads account configuration without calling Auth.
    const health = await client.evaluate(`fetch('/api/health').then(async response => ({code: response.status, status: (await response.json()).status}))`);
    const configured = accountMode !== 'offline';
    assert.deepEqual(health, {code: configured ? 200 : 503, status: configured ? 'ready' : 'degraded'}, 'Packaged server and renderer agree on account availability.');
    if (fixture) {
      const runtime = await client.evaluate(`fetch('/api/desktop/runtime-health').then(async response => ({code: response.status, ...await response.json()}))`);
      assert.equal(runtime.code, 200, 'The Electron-owned desktop server reports readiness.');
      assert.match(runtime.bootId, /^[a-f\d]{64}$/, 'The desktop server reports the current boot identity.');
      courierWorkspace = await verifyRecoveredCourier(client, fixture, deadline);
    }
    assert.deepEqual(client.exceptions, [], 'Packaged renderer has no uncaught JavaScript exceptions.');
    // The main process explicitly honors --user-data-dir; its server writes here.
    await fs.stat(path.join(userData, 'dentaya-server.log'));
    return {
      schemaVersion: 1, pass: true, platform: 'win32', freshProfile: true, packagedServer: true,
      bridgeIpc: true, modelInferenceTested: false, routes, rendererExceptions: 0,
      accountAccess: {
        mode: accountMode,
        loginFormEnabled: routes.find(route => route.requested === '/workspace').accountSubmitEnabled,
        registrationFormEnabled: routes.find(route => route.requested === '/register').accountSubmitEnabled,
        serverConfigurationStatus: health.status,
        liveAccountRequestsTested: false,
        ...(syntheticRegistration ? {syntheticRegistration} : {}),
        ...(courierWorkspace ? {courierWorkspace} : {}),
      },
    };
  } finally {
    client?.close();
    if (child?.pid && !processExit) {
      await exec('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true, shell: false, timeout: 15000}).catch(() => child.kill());
    }
    await fixture?.close();
    await fs.rm(profile, {recursive: true, force: true, maxRetries: 6, retryDelay: 500});
  }
}

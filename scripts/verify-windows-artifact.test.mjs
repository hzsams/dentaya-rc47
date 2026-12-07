import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {compareTrees, inside, openAsar, sha256, verifyAsarSource, verifySourceManifest, verifyWindowsArtifact} from './verify-windows-artifact.mjs';
import {CdpClient, desktopSmokeEnvironment, validateRouteSnapshot} from './smoke-windows-desktop.mjs';
import {createClient} from '@supabase/supabase-js';
import {desktopCourierFixture, desktopSignupFixture, prepareRecoveredAccountFixture} from './desktop-smoke-account-fixture.mjs';

const require = createRequire(import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dentaya-artifact-test-'));
  t.after(() => fs.rm(directory, {recursive: true, force: true}));
  const write = async (relative, value) => {const file = path.join(directory, relative); await fs.mkdir(path.dirname(file), {recursive: true}); await fs.writeFile(file, value); return file;};
  return {directory, write};
}

async function sourceFixture(t) {
  const f = await fixture(t);
  const pkg = {name: 'dentaya-production-rc', version: '1.0.0-rc.62', main: 'electron/main.cjs', dependencies: {next: '16.3.8'}};
  await f.write('source/electron/main.cjs', 'const electron = require("electron");\n');
  await f.write('source/electron/preload.cjs', 'contextBridge.exposeInMainWorld("dentayaDesktop", {});\n');
  await f.write('source/electron/aya/managed-runtime.cjs', 'exports.model = "pinned-model";\n');
  await f.write('source/package.json', JSON.stringify(pkg));
  await f.write('source/src/lib/i18n/dental-facts.json', '[{"fact":"synthetic verification fact"}]');
  const archive = path.join(f.directory, 'app.asar');
  const pack = () => require('@electron/asar').createPackage(path.join(f.directory, 'source'), archive);
  await pack();
  return {...f, pkg, archive, pack, project: path.join(f.directory, 'source')};
}

test('ASAR reader handles a real pinned @electron/asar archive and binds all Electron sources', async t => {
  const f = await sourceFixture(t);
  const result = await verifyAsarSource(f.project, f.archive, f.pkg);
  assert.equal(result.electronFiles, 3);
  assert.match(result.electronTreeSha256, /^[a-f\d]{64}$/);
  const archive = await openAsar(f.archive);
  try {assert.equal((await archive.read('electron/main.cjs')).toString(), 'const electron = require("electron");\n');}
  finally {await archive.close();}
});

test('ASAR source drift, missing files and wrong application version are rejected', async t => {
  const f = await sourceFixture(t);
  await f.write('source/electron/preload.cjs', 'tampered source');
  await assert.rejects(verifyAsarSource(f.project, f.archive, f.pkg), /packaged source matches checkout/);
  await f.pack();
  await assert.rejects(verifyAsarSource(f.project, f.archive, {...f.pkg, version: '1.0.0-rc.61'}), /ASAR package.json version/);
  await fs.rm(path.join(f.project, 'electron/aya/managed-runtime.cjs'));
  await assert.rejects(verifyAsarSource(f.project, f.archive, f.pkg), /checkout file list/);
});

test('an environment file or model weight hidden inside ASAR fails acceptance', async t => {
  const f = await sourceFixture(t);
  await f.write('source/.env.production', 'SYNTHETIC_SECRET=do-not-package');
  await f.pack();
  await assert.rejects(openAsar(f.archive), /environment file/);
  await fs.rm(path.join(f.project, '.env.production'));
  await f.write('source/electron/aya/hidden.gguf', 'synthetic-weight-marker');
  await f.pack();
  await assert.rejects(openAsar(f.archive), /model weights/);
});

test('truncated ASAR header and payload cannot pass archive inspection', async t => {
  const f = await sourceFixture(t), bytes = await fs.readFile(f.archive);
  await fs.writeFile(f.archive, bytes.subarray(0, 7));
  await assert.rejects(openAsar(f.archive), /size header is truncated/);
  await fs.writeFile(f.archive, bytes.subarray(0, bytes.length - 1));
  await assert.rejects(openAsar(f.archive), /entry is truncated/);
});

test('Next payload comparison checks bytes and rejects extra environment files', async t => {
  const f = await fixture(t);
  await f.write('build/server.js', 'standalone-server');
  await f.write('build/.next/BUILD_ID', 'exact-build-id');
  await f.write('build/.env.local', 'SYNTHETIC_SECRET=original-stays');
  await f.write('packaged/server.js', 'standalone-server');
  await f.write('packaged/.next/BUILD_ID', 'exact-build-id');
  assert.equal(await compareTrees(path.join(f.directory, 'build'), path.join(f.directory, 'packaged'), 'fixture'), 2);
  await f.write('packaged/.next/BUILD_ID', 'other-build-id');
  await assert.rejects(compareTrees(path.join(f.directory, 'build'), path.join(f.directory, 'packaged'), 'fixture'), /size|SHA-256/);
  await f.write('packaged/.next/BUILD_ID', 'exact-build-id');
  await f.write('packaged/.env.local', 'SYNTHETIC_SECRET=original-stays');
  await assert.rejects(compareTrees(path.join(f.directory, 'build'), path.join(f.directory, 'packaged'), 'fixture'), /file list/);
  assert.equal(await fs.readFile(path.join(f.directory, 'build/.env.local'), 'utf8'), 'SYNTHETIC_SECRET=original-stays');
});

test('integrity manifest is checked against exact current checkout bytes', async t => {
  const f = await fixture(t), source = 'exact-source\n';
  await f.write('electron/main.cjs', source);
  const manifest = {release: '1.0.0-rc.62', files: [{path: 'electron/main.cjs', size: Buffer.byteLength(source), sha256: hash(source)}]};
  await f.write('PAKET_BUTUNLUK.json', JSON.stringify(manifest));
  assert.equal(await verifySourceManifest(f.directory, manifest.release), await sha256(path.join(f.directory, 'PAKET_BUTUNLUK.json')));
  await f.write('electron/main.cjs', 'wrong-source\n');
  await assert.rejects(verifySourceManifest(f.directory, manifest.release), /source SHA-256/);
  await f.write('PAKET_BUTUNLUK.json', JSON.stringify({...manifest, files: [{...manifest.files[0], path: '../outside'}]}));
  await assert.rejects(verifySourceManifest(f.directory, manifest.release), /safe and unique/);
});

test('receipt paths cannot escape output and Windows acceptance cannot run on Linux', async () => {
  assert.equal(inside('/build/output', '/build/output/setup.exe'), true);
  for (const candidate of ['/build/output', '/build/output-old/setup.exe', '/build/setup.exe']) assert.equal(inside('/build/output', candidate), false);
  await assert.rejects(verifyWindowsArtifact({platform: 'linux'}), /requires a Windows runner/);
});

const ready = {
  origin: 'http://127.0.0.1:3210', pathname: '/login', ready: 'complete', bridge: true,
  hasNode: false, hasAuthSession: false, bodyLength: 200, loading: false,
  hasLogin: true, hasWorkspaceNavigation: false, hasAyaComposer: false, hasSettingsContent: false,
  hasRegistration: false, accountSubmitPresent: true, accountSubmitEnabled: false, accountConfigurationNotice: true,
};

test('desktop smoke requires genuine IPC bridge, isolated renderer and real guest route controls', () => {
  validateRouteSnapshot('/workspace', ready);
  validateRouteSnapshot('/ai', {...ready, pathname: '/ai', hasAyaComposer: true});
  validateRouteSnapshot('/settings', {...ready, pathname: '/settings', hasSettingsContent: true});
  assert.throws(() => validateRouteSnapshot('/settings', ready), /remains accessible without an account/);
  for (const change of [{bridge: false}, {hasNode: true}, {hasAuthSession: true}, {hasLogin: false}, {hasWorkspaceNavigation: true}, {loading: true}, {origin: 'http://localhost:3010'}]) {
    assert.throws(() => validateRouteSnapshot('/workspace', {...ready, ...change}));
  }
  assert.throws(() => validateRouteSnapshot('/ai', {...ready, pathname: '/ai'}), /local AYA composer/);
});

test('desktop smoke requires the packaged login and registration controls to match their account mode', () => {
  const registration = {...ready, pathname: '/register', hasRegistration: true};
  validateRouteSnapshot('/register', registration, 'offline');
  for (const [route, snapshot] of [['/workspace', ready], ['/register', registration]]) {
    const connected = {...snapshot, accountSubmitEnabled: true, accountConfigurationNotice: false};
    validateRouteSnapshot(route, connected, 'connected');
    validateRouteSnapshot(route, connected, 'recovered');
    assert.throws(() => validateRouteSnapshot(route, snapshot, 'connected'), /availability matches the connected build/);
    assert.throws(() => validateRouteSnapshot(route, snapshot, 'recovered'), /availability matches the recovered build/);
    assert.throws(() => validateRouteSnapshot(route, connected, 'offline'), /availability matches the offline build/);
    assert.throws(() => validateRouteSnapshot(route, {...connected, accountSubmitPresent: false}, 'connected'), /submit control exists/);
    assert.throws(() => validateRouteSnapshot(route, {...connected, accountConfigurationNotice: true}, 'connected'), /notice matches the connected build/);
  }
  assert.throws(() => validateRouteSnapshot('/register', {...registration, hasRegistration: false}), /opens the registration form/);
  assert.throws(() => validateRouteSnapshot('/register', registration, 'unknown'), /must be offline, connected, or recovered/);
});

test('desktop smoke environment is per-process and removes inherited account, model and Electron configuration', () => {
  const original = {
    PATH: 'keep-path', ELECTRON_RUN_AS_NODE: '1', AYA_API_KEY: 'synthetic-secret',
    OLLAMA_HOST: 'http://remote.invalid', DENTAYA_URL: 'http://wrong.invalid',
    AppData: 'other-appdata', LocalAppData: 'other-localappdata',
    DENTAYA_DESKTOP_BOOT_ID: 'inherited', DENTAYA_RUNTIME_SUPABASE_URL: 'https://configured.example.invalid',
    NEXT_PUBLIC_SUPABASE_URL: 'https://configured.example.invalid', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-public-key',
    next_public_supabase_anon_key: 'test-legacy-key', SUPABASE_SERVICE_ROLE_KEY: 'test-private-key',
  };
  const env = desktopSmokeEnvironment('/fresh-profile', original);
  assert.equal(env.PATH, original.PATH);
  assert.equal(env.APPDATA, path.join('/fresh-profile', 'appdata'));
  assert.equal(env.LOCALAPPDATA, path.join('/fresh-profile', 'localappdata'));
  for (const key of Object.keys(original).filter(key => key !== 'PATH')) assert.equal(env[key], undefined);
  assert.equal(original.ELECTRON_RUN_AS_NODE, '1');
});

test('recovered packaged signup fixture is usable by actual account recovery and needs native transport', async t => {
  const {directory} = await fixture(t);
  const {readDesktopAccountConnection} = require('../electron/account-connection.cjs');
  const provider = await prepareRecoveredAccountFixture(directory);
  t.after(provider.close);
  assert.deepEqual(readDesktopAccountConnection({localAppData: directory}), {url: provider.url, key: provider.key, kind: 'publishable'});
  const signup = new URL('/auth/v1/signup', provider.url);
  signup.searchParams.set('redirect_to', provider.redirect);
  const {email, name, password} = desktopSignupFixture;
  const response = await fetch(signup, {
    method: 'POST', headers: {'Content-Type': 'application/json', apikey: provider.key},
    body: JSON.stringify({email, password, data: {full_name: name}}),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).email, email);
  assert.deepEqual(provider.calls, {requests: 1, browserPreflights: 0, validRequests: 1});
  const preflight = await fetch(signup, {method: 'OPTIONS'});
  assert.equal(preflight.headers.has('access-control-allow-origin'), false);
  assert.deepEqual(provider.calls, {requests: 1, browserPreflights: 1, validRequests: 1});
});

test('packaged courier fixture requires native authentication and the exact organization and driver filters', async t => {
  const {directory} = await fixture(t);
  const {createAccountTransport} = require('../electron/account-transport.cjs');
  const provider = await prepareRecoveredAccountFixture(directory);
  t.after(provider.close);
  const {email, password, organizationId, userId, driverId, tracking} = desktopCourierFixture;
  const transport = createAccountTransport(provider);
  const login = await transport({method: 'POST', path: '/auth/v1/token?grant_type=password', body: JSON.stringify({email, password})});
  assert.equal(login.status, 200);
  const session = JSON.parse(login.body);
  assert.equal(session.user.id, userId);
  const authorization = `Bearer ${session.access_token}`;
  const backend = createClient(provider.url, provider.key, {
    auth: {persistSession: false, autoRefreshToken: false}, global: {headers: {Authorization: authorization}},
  });
  t.after(() => backend.auth.dispose());
  const {data: {user}} = await backend.auth.getUser(session.access_token);
  assert.equal(user.id, userId);
  const membership = await backend.from('memberships').select('role').eq('user_id', userId).eq('organization_id', organizationId).eq('status', 'active').maybeSingle();
  assert.equal(membership.data.role, 'courier');
  const organization = await backend.from('organizations').select('org_type').eq('id', organizationId).maybeSingle();
  assert.equal(organization.data.org_type, 'courier');
  const driver = await backend.from('courier_drivers').select('id').eq('organization_id', organizationId).eq('user_id', userId).maybeSingle();
  assert.equal(driver.data.id, driverId);
  const deliveries = await backend.from('shipments').select('tracking_code', {count: 'exact'}).eq('courier_org_id', organizationId).in('courier_driver_id', [driverId]);
  assert.equal(deliveries.count, 1);
  assert.equal(deliveries.data[0].tracking_code, tracking);
  assert.equal((await backend.from('shipments').select('tracking_code')).status, 403);
  const logout = await transport({method: 'POST', path: '/auth/v1/logout?scope=local', authorization});
  assert.equal(logout.status, 204);
  assert.deepEqual(provider.courierCalls, {logins: 1, logouts: 1, authority: 1, driverReads: 1, shipmentReads: 1, forbiddenReads: 1, unexpectedWrites: 0});
});

class FakeSocket extends EventTarget {
  messages = [];
  send(text) {this.messages.push(JSON.parse(text));}
  receive(message) {this.dispatchEvent(new MessageEvent('message', {data: JSON.stringify(message)}));}
  close() {this.dispatchEvent(new Event('close'));}
}

test('Node WebSocket CDP client matches out-of-order responses and preserves renderer exceptions', async () => {
  const socket = new FakeSocket(), client = new CdpClient(socket, 1000);
  const first = client.call('Page.enable'), second = client.evaluate('location.pathname');
  socket.receive({id: socket.messages[1].id, result: {result: {value: '/workspace'}}});
  socket.receive({id: socket.messages[0].id, result: {}});
  assert.equal(await second, '/workspace');
  assert.deepEqual(await first, {});
  socket.receive({method: 'Runtime.exceptionThrown', params: {exceptionDetails: {exception: {description: 'synthetic renderer failure'}}}});
  assert.deepEqual(client.exceptions, ['synthetic renderer failure']);
  const pending = client.call('Page.navigate');
  socket.receive({id: socket.messages.at(-1).id, error: {message: 'Invalid URL'}});
  await assert.rejects(pending, /CDP Page.navigate: Invalid URL/);
  client.close();
});

test('CDP timeout or renderer disconnect rejects acceptance instead of hanging', async () => {
  const socket = new FakeSocket(), client = new CdpClient(socket, 5);
  await assert.rejects(client.call('Page.enable'), /timed out/);
  const pending = client.call('Runtime.enable');
  socket.close();
  await assert.rejects(pending, /connection closed/);
});

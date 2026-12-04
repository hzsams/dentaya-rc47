import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.DENTAYA_LOGISTICS_PORT || '3087';
const base = `http://127.0.0.1:${port}`;
const backend = 'http://127.0.0.1:54321';
const output = process.env.DENTAYA_LOGISTICS_SCREENSHOTS;
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const id = index => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const organization = { id: id(20), name: 'RC64 Kurye Ağı', org_type: 'courier' };
const user = { id: id(21), email: 'driver@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {}, created_at: '2026-12-04T08:00:00Z' };
const ownDriver = { id: id(22), full_name: 'Örnek Kurye', vehicle_type: 'motorcycle', plate: '34 DYA 064', status: 'available' };
const otherDriver = { id: id(23), full_name: 'Diğer Kurye', vehicle_type: 'car', plate: '34 DYA 065', status: 'available' };
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const accessToken = `${encode({ alg:'HS256' })}.${encode({ sub:user.id, exp:expiresAt })}.synthetic`;
const session = { access_token:accessToken, refresh_token:'synthetic-refresh', expires_at:expiresAt, token_type:'bearer', user };
const date = '2026-12-04T08:30:00Z';
const shipment = (index, tracking, status, driver) => ({
  id:id(index), case_id:id(index + 10), from_org_id:id(30), to_org_id:id(31), courier_org_id:organization.id,
  courier_driver_id:driver?.id ?? null, courier_name:driver?.full_name ?? null, tracking_code:tracking, status,
  created_at:date, updated_at:date, pickup_at:status==='in_transit' ? date : null, delivered_at:null,
  pickup_label:'Örnek Laboratuvar', dropoff_label:'Örnek Klinik',
  pickup_address_text:'Döküm Sokak 12, Kadıköy', dropoff_address_text:'Atlas Sokak 8, Üsküdar',
  pickup_lat:null, pickup_lng:null, dropoff_lat:null, dropoff_lng:null,
});
const driverRows = [shipment(40,'DYA-RC64-001','pickup_requested',ownDriver), shipment(41,'DYA-RC64-002','in_transit',ownDriver)];
const unassigned = shipment(42,'DYA-RC64-003','pickup_requested',null);
const other = shipment(43,'DYA-RC64-004','in_transit',otherDriver);
const errors = [];
const writes = [];

async function createContext(browser, role, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(session => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal{display:none!important}';
      document.head.appendChild(style);
    });
  }, session);
  let shipments = role === 'courier' ? driverRows.map(row => ({...row})) : [...driverRows, unassigned, other].map(row => ({...row}));
  await context.route(`${backend}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const resource = url.pathname.split('/').at(-1);
    let body = [];
    if (resource === 'user') body = user;
    if (resource === 'memberships') body = [{ organization_id:organization.id, user_id:user.id, status:'active', role }];
    if (resource === 'organizations') body = [organization];
    if (resource === 'courier_drivers') body = role === 'courier' ? [ownDriver] : [ownDriver, otherDriver];
    if (resource === 'shipments' && request.method() === 'GET') {
      assert.equal(url.searchParams.get('courier_org_id'), `eq.${organization.id}`);
      if (role === 'courier') assert.equal(url.searchParams.get('courier_driver_id'), `in.(${ownDriver.id})`);
      body = shipments;
    }
    if (resource === 'shipments' && request.method() === 'PATCH') {
      const patch = request.postDataJSON();
      const key = url.searchParams.get('id')?.slice(3);
      const target = shipments.find(row => row.id === key);
      assert.ok(target);
      assert.equal(url.searchParams.get('status'), `eq.${target.status}`);
      if ('courier_driver_id' in patch) {
        assert.equal(role, 'admin');
        assert.equal(url.searchParams.get('courier_driver_id'),'is.null');
        target.courier_name = ownDriver.full_name;
      } else assert.equal(url.searchParams.get('courier_driver_id'), `eq.${ownDriver.id}`);
      shipments = shipments.map(row => row.id === key ? {...row, ...patch} : row);
      writes.push({ role, patch });
      body = [{ id:key }];
    }
    if (resource === 'shipment_events') body = [{ id:id(51), event_type:'driver_changed', to_status:'pickup_requested', occurred_at:date }];
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods':'GET,PATCH,OPTIONS', 'access-control-expose-headers':'Content-Range' };
    if (Array.isArray(body)) headers['content-range'] = body.length ? `0-${body.length-1}/${body.length}` : '*/0';
    if (request.headers().accept?.includes('application/vnd.pgrst.object+json') && Array.isArray(body)) body = body[0] ?? null;
    if (request.method() === 'OPTIONS') await route.fulfill({status:204,headers});
    else await route.fulfill({ status:200, json:body, headers });
  });
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  return context;
}

let server, browser, log = '', serverExit = null;
try {
  if (output) await mkdir(output, { recursive:true });
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname','127.0.0.1','--port',port], {
    cwd:root, env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SUPABASE_URL:backend,NEXT_PUBLIC_SUPABASE_ANON_KEY:'logistics-fixture',NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY:''}, stdio:['ignore','pipe','pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { log = (log+data).slice(-22000); });
  server.on('exit', code => {serverExit = code ?? 1;});
  const deadline = Date.now() + 90000;
  let ready = false;
  while (Date.now() < deadline && serverExit === null) {
    try { if ((await fetch(`${base}/logistics`, {signal:AbortSignal.timeout(8000)})).ok) { ready = true; break; } } catch { /* Allow startup and compilation. */ }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ headless:true, ...(process.env.DENTAYA_CHROMIUM_PATH ? {executablePath:process.env.DENTAYA_CHROMIUM_PATH} : {}), args:['--no-sandbox','--disable-dev-shm-usage'] });
  const driverContext = await createContext(browser,'courier',{width:1920,height:1080});
  const driver = await driverContext.newPage();
  await driver.goto(`${base}/logistics`);
  const workspace = driver.locator('main.logistics-page');
  await workspace.getByRole('heading',{name:'DentAYA Logistics'}).waitFor();
  await workspace.getByRole('button',{name:'DYA-RC64-001',exact:true}).waitFor();
  assert.equal(await workspace.locator('tbody tr').count(), 2);
  assert.equal(await workspace.getByText('Diğer Kurye').count(), 0);
  assert.equal(await driver.locator('a[href="/design"], a[href="/patients"], a[href="/logistics?view=dispatch"]').count(), 0);
  assert.equal(await workspace.locator('.logistics-tabs').count(), 0);
  if (output) await driver.screenshot({ path:path.join(output,'RC64-lojistik-anasayfa-1080p.png'), fullPage:true });
  await driver.goto(`${base}/logistics?view=tasks`);
  await workspace.getByRole('heading',{name:'Gönderiler',exact:true}).waitFor();
  await workspace.getByRole('button',{name:'DYA-RC64-002',exact:true}).click();
  await workspace.getByRole('heading',{name:'DYA-RC64-002',exact:true}).waitFor();
  await workspace.getByRole('heading',{name:'Gönderi geçmişi',exact:true}).waitFor();
  await driver.setViewportSize({width:3840,height:2160});
  assert.ok(await workspace.evaluate(node=>node.scrollWidth <= node.clientWidth));
  if (output) await driver.screenshot({ path:path.join(output,'RC64-lojistik-gorev-detay-4K.png'), fullPage:true });
  await driver.goto(`${base}/logistics?view=map`);
  await workspace.getByText('Doğrulanmış alım ve teslim koordinatları gerekli.',{exact:true}).waitFor();
  assert.equal(await workspace.locator('iframe').count(), 0);
  await driver.goto(`${base}/logistics?view=tasks`);
  await workspace.getByRole('button',{name:'DYA-RC64-001',exact:true}).click();
  await workspace.getByRole('button',{name:'Teslim aldım',exact:true}).click();
  await workspace.getByRole('button',{name:'Yola çıktım',exact:true}).waitFor();
  await driverContext.close();

  const managerContext = await createContext(browser,'admin',{width:1920,height:1080});
  const manager = await managerContext.newPage();
  await manager.goto(`${base}/logistics?view=dispatch`);
  const dispatch = manager.locator('main.logistics-page');
  await dispatch.getByRole('button',{name:'DYA-RC64-003',exact:true}).waitFor();
  const selector = dispatch.getByLabel('Sürücü',{exact:true});
  await selector.waitFor();
  assert.equal(await selector.locator('option').count(), 3);
  if (output) await manager.screenshot({ path:path.join(output,'RC64-lojistik-kurye-atama-1080p.png'), fullPage:true });
  await selector.selectOption(ownDriver.id);
  await dispatch.getByText('Bu görünümde gönderi yok.',{exact:true}).waitFor();
  await managerContext.close();
  assert.deepEqual(writes,[{role:'courier',patch:{status:'picked_up'}},{role:'admin',patch:{courier_driver_id:ownDriver.id}}]);
  assert.deepEqual(errors,[]);
  console.log('PASS: internal views, assigned driver scope, no map placeholder, optimistic pickup and dispatcher assignment. Chromium with synthetic REST fixtures.');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

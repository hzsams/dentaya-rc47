import { checkRowNavigation } from './support/check-row-navigation.mjs';
import { browserServerArgs } from './support/browser-server.mjs';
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
const ownDriver = { id: id(22), user_id: user.id, full_name: 'Örnek Kurye', vehicle_type: 'motorcycle', plate: '34 DYA 064', status: 'available' };
const otherDriver = { id: id(23), user_id: id(29),full_name: 'Diğer Kurye', vehicle_type: 'car', plate: '34 DYA 065', status: 'available' };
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
const rosterReads = {courier:0, admin:0};

async function createContext(browser, role, viewport) {
  const context = await browser.newContext({viewport, geolocation:{latitude:40.99,longitude:29.03,accuracy:16}, permissions:['geolocation']});
  await context.addInitScript(({session,origin}) => {
    if (window.location.origin !== origin) return;
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal{display:none!important}';
      document.head.appendChild(style);
    });
  }, {session,origin:base});
  let shipments = role === 'courier' ? driverRows.map(row => ({...row})) : [...driverRows, unassigned, other].map(row => ({...row}));
  let proof = null;
  let linked = false;
  await context.route(`${backend}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const resource = url.pathname.split('/').at(-1);
    let body = [];
    if (resource === 'user') body = user;
    if (resource === 'memberships') body = [{ organization_id:organization.id, user_id:user.id, status:'active', role }];
    if (resource === 'organizations') body = [organization];
    if (resource === 'courier_drivers') {
      rosterReads[role]++;
      body = role === 'courier' ? [ownDriver] : [ownDriver, otherDriver];
    }
    if (resource === 'courier_locations' && request.method() === 'POST') {
      const position = request.postDataJSON();
      assert.equal(role,'courier');
      assert.equal(position.courier_driver_id,ownDriver.id);
      assert.equal(position.shipment_id,id(40));
      assert.equal(position.latitude,40.99);
      assert.equal(position.longitude,29.03);
    }
    if (resource === 'dentaya_list_courier_driver_candidates') {
      assert.equal(role, 'admin');
      assert.deepEqual(request.postDataJSON(),{p_organization_id:organization.id});
      body = linked ? [] : [{membership_id:id(72),full_name:'Yeni Kurye',email:'candidate@example.invalid'}];
    }
    if (resource === 'dentaya_link_courier_driver_profile') {
      assert.equal(role, 'admin');
      assert.deepEqual(request.postDataJSON(),{p_organization_id:organization.id,p_membership_id:id(72),p_full_name:'Yeni Kurye',p_vehicle_type:'motorcycle',p_plate:'34 TST 072',p_driver_profile_id:null});
      linked = true;
      body = id(73);
    }
    if (resource === 'dentaya_complete_delivery') {
      const payload = request.postDataJSON();
      assert.equal(role, 'courier');
      assert.equal(payload.p_shipment_id,id(40));
      assert.equal(payload.p_recipient_name,'Resepsiyon');
      assert.equal(payload.p_confirmation_code,'4123');
      assert.equal(payload.p_delivery_note,'Teslim alana bilgi verildi.');
      shipments = shipments.map(row => row.id === payload.p_shipment_id ? {...row,status:'delivered',delivered_at:new Date().toISOString()} : row);
      proof = {id:id(50),shipment_id:id(40),recipient_name:'Resepsiyon',confirmation_code_last4:'4123',delivery_note:payload.p_delivery_note,photo_path:null,created_at:date,created_by:user.id};
      body = id(50);
    }
    if (resource === 'shipment_delivery_proofs' && proof && url.searchParams.get('shipment_id') === `eq.${id(40)}`) body = [proof];
    if (resource === 'shipment_delivery_proofs' && url.searchParams.get('delivery_note') === 'not.is.null') {
      assert.equal(url.searchParams.get('shipment_id'),`in.(${id(40)})`);
      assert.equal(url.searchParams.get('select'),'shipment_id,delivery_note,created_at');
      body = [{shipment_id:proof.shipment_id,delivery_note:proof.delivery_note,created_at:proof.created_at}];
    }
    if (resource === 'shipments' && request.method() === 'GET') {
      assert.equal(url.searchParams.get('courier_org_id'), `eq.${organization.id}`);
      if (role === 'courier') assert.equal(url.searchParams.get('courier_driver_id'), `in.(${ownDriver.id})`);
      body = url.searchParams.get('status') === 'eq.delivered' ? shipments.filter(row => row.status === 'delivered') : shipments;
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
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods':'GET,POST,PATCH,OPTIONS', 'access-control-expose-headers':'Content-Range' };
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
  server = spawn(process.execPath, browserServerArgs(port), {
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
  await checkRowNavigation(workspace);
  assert.equal(await workspace.getByText('Diğer Kurye').count(), 0);
  assert.equal(await driver.locator('a[href="/design"], a[href="/patients"], a[href="/logistics?view=dispatch"]').count(), 0);
  assert.equal(await workspace.locator('.logistics-tabs').count(), 0);
  if (output) await driver.screenshot({ path:path.join(output,'RC64-lojistik-anasayfa-1080p.png'), fullPage:true });
  const menu = driver.locator('#workspace-module-links');
  await menu.getByRole('link',{name:'Görevlerim',exact:true}).click();
  await workspace.getByRole('heading',{name:'Görevlerim',exact:true}).waitFor();
  await workspace.getByRole('heading',{name:'Gönderiler',exact:true}).waitFor();
  await workspace.getByRole('button',{name:'DYA-RC64-002',exact:true}).click();
  await workspace.getByRole('heading',{name:'DYA-RC64-002',exact:true}).waitFor();
  await workspace.getByRole('heading',{name:'Gönderi geçmişi',exact:true}).waitFor();
  await driver.setViewportSize({width:3840,height:2160});
  assert.ok(await workspace.evaluate(node=>node.scrollWidth <= node.clientWidth));
  if (output) await driver.screenshot({ path:path.join(output,'RC64-lojistik-gorev-detay-4K.png'), fullPage:true });
  await workspace.getByRole('searchbox',{name:'Gönderi ara'}).fill('not-a-tracking-code');
  await workspace.getByText('Filtrelerle eşleşen gönderi yok.',{exact:true}).waitFor();
  await menu.getByRole('link',{name:'Alınacak Paketler',exact:true}).click();
  await workspace.getByRole('heading',{name:'Alınacak Paketler',exact:true}).waitFor();
  await workspace.getByRole('button',{name:'DYA-RC64-001',exact:true}).waitFor();
  assert.equal(await workspace.locator('tbody tr').count(),1);
  await menu.getByRole('link',{name:'Teslimatlar',exact:true}).click();
  await workspace.getByRole('heading',{name:'Teslimatlar',exact:true}).waitFor();
  await workspace.getByRole('button',{name:'DYA-RC64-002',exact:true}).waitFor();
  assert.equal(await workspace.locator('tbody tr').count(),1);
  await menu.getByRole('link',{name:'Rota ve Harita',exact:true}).click();
  await workspace.getByText('Doğrulanmış alım ve teslim koordinatları gerekli.',{exact:true}).waitFor();
  assert.equal(await workspace.locator('iframe').count(), 0);
  const directions = await workspace.getByRole('link',{name:'Yol tarifini aç',exact:true}).getAttribute('href');
  assert.equal(new URL(directions).searchParams.get('destination'),'Atlas Sokak 8, Üsküdar');
  assert.equal(await workspace.getByRole('button',{name:'Rota hesapla',exact:true}).count(),0);
  const readsBefore = rosterReads.courier;
  await workspace.getByRole('button',{name:'Gönderileri yenile',exact:true}).click();
  await workspace.getByRole('button',{name:'Gönderileri yenile',exact:true}).waitFor();
  assert.ok(rosterReads.courier > readsBefore);
  await menu.getByRole('link',{name:'Görevlerim',exact:true}).click();
  await workspace.getByRole('button',{name:'DYA-RC64-001',exact:true}).click();
  await workspace.getByRole('button',{name:'Konumumu paylaş',exact:true}).click();
  await workspace.getByText('Konum gönderiye işlendi.',{exact:true}).waitFor();
  await workspace.getByRole('button',{name:'Teslim aldım',exact:true}).click();
  await workspace.getByRole('button',{name:'Yola çıktım',exact:true}).click();
  await workspace.getByRole('button',{name:'Teslimatı tamamla',exact:true}).click();
  await workspace.getByLabel('Teslim alan kişi *',{exact:true}).fill('Resepsiyon');
  await workspace.getByLabel('Teslim kodu / PIN',{exact:true}).fill('4123');
  await workspace.getByLabel('Kurye notu',{exact:true}).fill('Teslim alana bilgi verildi.');
  await workspace.getByRole('button',{name:'Teslimatı kanıtla ve tamamla',exact:true}).click();
  await workspace.getByText('Teslimat tamamlandı ve teslimat kanıtı kaydedildi.',{exact:true}).waitFor();
  await menu.getByRole('link',{name:'Gönderi Geçmişi',exact:true}).click();
  await workspace.getByRole('heading',{name:'Gönderi Geçmişi',exact:true}).waitFor();
  await workspace.getByText('Resepsiyon',{exact:true}).waitFor();
  assert.equal(await workspace.getByRole('button',{name:'Teslimatı tamamla',exact:true}).count(),0);
  await menu.getByRole('link',{name:'Gönderi notları',exact:true}).click();
  const notes = driver.locator('main.courier-shipment-notes');
  await notes.getByText('Teslim alana bilgi verildi.',{exact:true}).waitFor();
  assert.equal(await notes.locator('tbody tr').count(),1);
  assert.equal(await notes.getByText('Resepsiyon',{exact:true}).count(),0);
  for (const [name, pathname, selector] of [
    ['Bildirimler','/notifications','main h1'],
    ['AYA Logistics','/ai','main.aya-page'],
    ['Ayarlar','/settings','main.settings-studio'],
  ]) {
    await menu.getByRole('link',{name,exact:true}).click();
    await driver.waitForURL(url => url.pathname === pathname);
    await driver.locator(selector).waitFor();
  }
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
  const profileForm = dispatch.getByRole('region',{name:'Sürücü profili bağla',exact:true});
  await profileForm.getByLabel('Kurye hesabı',{exact:true}).selectOption(id(72));
  await profileForm.getByLabel('Plaka',{exact:true}).fill('34 TST 072');
  await profileForm.getByRole('button',{name:'Profili bağla',exact:true}).click();
  await profileForm.getByText('Kurye hesabı sürücü profiline bağlandı.',{exact:true}).waitFor();
  await managerContext.close();
  assert.deepEqual(writes,[{role:'courier',patch:{status:'picked_up'}},{role:'courier',patch:{status:'in_transit'}},{role:'admin',patch:{courier_driver_id:ownDriver.id}}]);
  assert.deepEqual(errors,[]);
  console.log('PASS: courier navigation, scoped views and notes, refresh, address directions, pickup, transport, delivery proof, dispatcher assignment and profile linking. Chromium with synthetic REST fixtures.');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

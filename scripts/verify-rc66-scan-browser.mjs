// Requires the local fixture server on 3078. No production requests or real account.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

const base = 'http://127.0.0.1:3078';
const backend = 'http://127.0.0.1:54321';
const output = process.env.DENTAYA_SCREENSHOT_DIR || await fs.mkdtemp(path.join(os.tmpdir(),'dentaya-scan-aya-'));
await fs.mkdir(output,{recursive:true});
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const id = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const clinic = { id: id(1), org_type: 'clinic', name: 'Synthetic Clinic' };
const patient = { id: id(2), first_name: 'Example', last_name: 'Patient', external_ref: 'SYNTHETIC' };
const visit = { id: id(3), case_number: 'SCAN-TEST', patient_id: patient.id, patient_reference: 'SYNTHETIC', title: 'Scan fixture', tooth_codes: ['46'], status: 'design' };
const user = { id: id(4), email: 'scan-fixture@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const writes = [], errors = [];

async function installBackend(page) {
  await page.route(`${backend}/**`, async route => {
    const request = route.request(), url = new URL(request.url());
    const table = url.pathname.split('/').at(-1), method = request.method();
    let body = [];
    if (method === 'OPTIONS') body = {};
    else if (url.pathname.startsWith('/auth/')) body = { user };
    else if (table === 'memberships') body = [{ organization_id: clinic.id, user_id: user.id, role: 'owner', status: 'active' }];
    else if (table === 'organizations') body = [clinic];
    else if (table === 'patients') body = [patient, {...patient,id:id(20),first_name:'Other',external_ref:'SECOND'}];
    else if (table === 'cases') body = [visit];
    else if (table === 'profiles') body = [{ id: user.id, full_name: 'Fixture Operator' }];
    else if (url.pathname.startsWith('/storage/v1/object/dentaya-files/') && method === 'POST') {
      writes.push({ table: 'storage', path: decodeURIComponent(url.pathname.slice('/storage/v1/object/dentaya-files/'.length)) });
      body = { Key: url.pathname, Id: id(5) };
    } else if (['scan_sessions', 'attachments'].includes(table) && method === 'POST') {
      writes.push({ table, payload: request.postDataJSON() });
    } else if (table === 'scan_sessions') {
      body = writes.filter(item => item.table === 'scan_sessions').map(item => ({ ...item.payload, id: id(6) }));
    }
    if (request.headers().accept?.includes('application/vnd.pgrst.object+json') && Array.isArray(body)) body = body[0] ?? null;
    await route.fulfill({ status: 200, json: body, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  });
  await page.addInitScript(account => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal{visibility:hidden!important}';
      document.head.appendChild(style);
    });
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const payload = btoa(JSON.stringify({ sub: account.id, exp, aud: 'authenticated', role: 'authenticated' }));
    localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.synthetic`, refresh_token: 'synthetic', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: account }));
    localStorage.setItem('dentaya:locale:v1', 'tr');
    localStorage.setItem('dentaya:experience:v1', JSON.stringify({ motion: 'reduced' }));
  }, user);
  page.on('pageerror', error => errors.push(error.message));
}

const upperGeometry = new THREE.BoxGeometry(32, 18, 12);
const upper = {
  name: 'sentetik-ust.stl', mimeType: 'model/stl',
  buffer: Buffer.from(new STLExporter().parse(new THREE.Mesh(upperGeometry))),
};
upperGeometry.dispose();
const mutations=[],checks=[];
const evidence={mockBridge:true,syntheticSTL:true,checks,mutations,errors,writes,pass:false};
let page,browser;

try {
  const deadline = Date.now() + 65000;
  let ready = false;
  while (Date.now() < deadline) {
    try { if ((await fetch(`${base}/scan-studio`, { signal: AbortSignal.timeout(5000) })).ok) { ready = true; break; } } catch (error) {
      if (Date.now() >= deadline) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(ready, 'Scan editor server did not start');
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.DENTAYA_CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  page = await browser.newPage({ serviceWorkers:'block', viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(20000);
 await page.route('**/*', route=>new URL(route.request().url()).origin===base ? route.continue() : route.abort('blockedbyclient'));

  await installBackend(page);
  page.on('request', r=>{
    if(r.url().startsWith(backend+'/')&&!['GET','OPTIONS','HEAD'].includes(r.method()))mutations.push([r.method(),new URL(r.url()).pathname]);
  });
  await page.addInitScript(()=>{
    const q=window.ayaProbe={calls:[],cancelled:[],defer:false,released:false,returned:0};
    window.dentayaDesktop={
      onOpenPreferences:()=>()=>{},
      localAyaStatus:async()=>({ok:true,models:[{name:'test',size:1}],progress:{running:false}}),
      localAyaChat:async input=>{
        q.calls.push(structuredClone(input));
        if(q.defer)await new Promise(resolve=>{q.release=()=>{q.released=true;resolve()}});
        q.returned++;
        return {ok:true,output:'Yerel öneri'};
      },
      localAyaCancel:async id=>{q.cancelled.push(id);return {ok:true}}
    };
  });
  await page.goto(`${base}/scan-studio?case=${visit.id}`);
  const studio = page.locator('.scan-studio'), save = studio.locator('[data-scan-save]');
  const fileInput = studio.locator('[data-scan-file]').and(studio.getByLabel('STL / PLY dosyası', { exact: true }));
  const stage = name => studio.getByRole('button', { name, exact: true });
  const viewer = studio.locator('.scan-workspace-viewer');
  const visibleFile = name => viewer.locator('.scan-view-caption').filter({ hasText: name });
  const triangles = count => page.waitForFunction(expected => Number(document.querySelector('.scan-workspace-viewer')?.dataset.scanTriangles) === expected, count);
  const open = async name => {
    await studio.getByRole('button', { name, exact: true }).click();
    const dialog = page.getByRole('dialog', { name, exact: true });
    await dialog.waitFor();
    return dialog;
  };
  const close = async dialog => { await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); };
  await studio.waitFor();
  await studio.locator('.scan-stage').first().waitFor();
  assert.ok(await save.isDisabled(), 'No save with an empty slot');
  assert.equal(await studio.getByText('Bağlı', { exact: true }).count(), 0, 'No connected-device claim without an SDK');
  assert.equal(await studio.getByText('98%', { exact: true }).count(), 0, 'No default measured quality claim');

  await stage('Üst çene').click();
  await fileInput.setInputFiles(upper);
  await visibleFile(upper.name).waitFor();
  await triangles(12);
  assert.ok(await save.isDisabled(), 'Valid STL alone cannot bypass the millimetre gate');
  const toggle=page.locator('[data-scan-aya-toggle]'),panel=page.locator('[data-scan-aya]'),input=panel.locator('textarea'),send=panel.locator('[data-scan-ask]'),apply=panel.locator('[data-scan-apply]');
  const wire=studio.locator('.scan-camera [aria-pressed]');
  const current=()=>viewer.getAttribute('data-scan-arch');
  const settled=()=>page.evaluate(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)});
  const capture=async name=>{await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'})};
  const ensurePanel=async()=>{
    if(!await input.isVisible())await toggle.click();
    await input.waitFor();
  };
  const mark=key=>{checks.push(key);console.log('PASS',key)};
  let count=0;
  const ask=async(question,defer=false)=>{
    await ensurePanel();
    await page.evaluate(defer=>{window.ayaProbe.defer=defer},defer);
    await input.fill(question);
    await send.click();
    count++;
    await page.waitForFunction(n=>window.ayaProbe.calls.length>=n,count);
    if(!defer) {
      await page.waitForFunction(n=>window.ayaProbe.returned===n,count);
      await settled();
      await panel.getByText('Yerel öneri',{exact:false}).first().waitFor();
    }
  };
  assert.equal(await wire.getAttribute('aria-pressed'),'false');
  await ensurePanel();
  await input.fill('Hangi çene etkin ve dosya kaydedildi mi?');
  await send.click();
  await panel.getByText(/Uygulama durumu .*Üst çene .*Dosya kaydedilmedi.*birimi doğrulanmadı/).waitFor();
  assert.equal(await page.evaluate(()=>window.ayaProbe.calls.length),0);
  assert.equal(await apply.isVisible(),false);
  await capture('verified-state');
  mark('Verified current arch, unit and file state without model or tool');
  await ask('Alt çeneye geç');
  await apply.waitFor();
  assert.equal(await current(),'upper');
  assert.equal(await wire.getAttribute('aria-pressed'),'false');
  assert.deepEqual(mutations,[]);
  await capture('lower-proposal');
  mark('No arch change before explicit approval');
  await apply.click();
  await viewer.and(page.locator('[data-scan-arch=lower]')).waitFor();
  assert.ok(await save.isDisabled());
  assert.equal(await apply.isVisible(),false);
  mark('Approval selects lower, then consumes the proposal');
  await stage('Üst çene').click();
  await triangles(12);
  await ask('Tel kafesi aç');
  await apply.waitFor();
  assert.equal(await wire.getAttribute('aria-pressed'),'false');
  await page.locator('.scan-canvas canvas[data-wireframe=false]').waitFor();
  await apply.click();
  await page.locator('.scan-canvas canvas[data-wireframe=true]').waitFor();
  assert.equal(await wire.getAttribute('aria-pressed'),'true');
  assert.equal(await current(),'upper');
  await capture('wire-enabled');
  mark('Wireframe changes the actual canvas only after click');
  await ask('Kaydet');
  assert.equal(await apply.isVisible(),false);
  assert.ok(await save.isDisabled());
  assert.deepEqual(mutations,[]);
  mark('A save request cannot offer a tool or bypass the mm gate');
  await ask('Alt çeneye geç',true);
  await page.waitForFunction(()=>typeof window.ayaProbe.release==='function');
  await stage('Kapanış').click();
  assert.equal(await current(),'bite');
  await page.evaluate(()=>window.ayaProbe.release());
  await page.waitForFunction(n=>window.ayaProbe.released&&window.ayaProbe.returned===n,count);
  await settled();
  await ensurePanel();
  assert.equal(await apply.isVisible(),false);
  assert.equal(await current(),'bite');
  assert.equal(await panel.getByText('Yerel öneri',{exact:false}).count(),0);
  await capture('late-reply-blocked');
  mark('Delayed reply after manual arch change has no stale action or answer');
  const calls=await page.evaluate(()=>window.ayaProbe.calls);
  evidence.cancelCount=await page.evaluate(()=>window.ayaProbe.cancelled.length);
  assert.equal(evidence.cancelCount,1);
  assert.equal(calls.length,count);
  const forbidden=[user.id,user.email,patient.id,patient.external_ref,clinic.id,clinic.name,visit.id,visit.case_number,upper.name,upper.name.slice(0,-4)];
  evidence.facts=[];
  for(const c of calls){
    for(const value of forbidden)assert.ok(!JSON.stringify(c).includes(value),'No IDs or filenames in model request');
    const facts=JSON.parse(c.prompt.split('\n').find(line=>line.startsWith('{')));
    assert.equal(facts.arch,'upper');
    assert.equal(facts.loaded,true);
    assert.equal(facts.triangles,12);
    assert.equal(facts.mmConfirmed,false);
    evidence.facts.push(facts);
  }
  assert.equal(evidence.facts[1].wireframe,false);
  assert.equal(evidence.facts[2].wireframe,true);
  mark('Four prompts carry current facts and no synthetic identifiers or filenames');
  await stage('Üst çene').click();
  await triangles(12);
  const record=await open('Kayıt bilgileri');
  const subject=record.locator('select').first();
  const units=record.locator('[data-scan-unit]');
  await units.check();
  await record.locator('summary').click();
  const notes=record.locator('textarea');
  await notes.fill('previous patient note');
  page.once('dialog',dialog=>dialog.dismiss());
  await subject.selectOption(id(20));
  assert.equal(await subject.inputValue(),patient.id);
  assert.equal(await notes.inputValue(),'previous patient note');
  assert.equal(await units.isChecked(),true);
  mark('Cancelling patient switch preserves draft, unit and note');
  page.once('dialog',dialog=>dialog.accept());
  await subject.selectOption(id(20));
  assert.equal(await subject.inputValue(),id(20));
  assert.equal(await notes.inputValue(),'');
  assert.equal(await units.isChecked(),false);
  assert.equal(await units.isDisabled(),true);
  assert.equal(await record.locator('select').nth(1).inputValue(),'');
  await close(record);
  assert.ok(await save.isDisabled());
  assert.equal(await visibleFile(upper.name).count(),0);
  await ensurePanel();
  await input.fill('Hangi çene etkin?');
  await send.click();
  await panel.getByText(/Üst çene .*Dosya yok/).waitFor();
  assert.equal(await page.evaluate(()=>window.ayaProbe.calls.length),count);
  mark('New patient inherits no scan, analysis, case, units or notes');
  assert.deepEqual(writes,[]);
  assert.deepEqual(mutations,[]);
  assert.deepEqual(errors,[]);
  mark('No backend mutation and no page error');
  evidence.pass=true;
} catch(error) {
  console.error(error);
  evidence.error=String(error);
  if(page) {
    console.error((await page.locator('body').innerText().catch(()=>'' )).slice(0,1000));
    await page.screenshot({path:path.join(output,'failure.png'),timeout:10000}).catch(()=>{});
  }
  process.exitCode=1;
} finally {
  await browser?.close();
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify(evidence,null,2));
}

import { checkLabDirectory } from './support/lab-directory-fixture.mjs';
import { checkRowNavigation } from './support/check-row-navigation.mjs';
import assert from 'node:assert/strict';
import { checkScanHistory } from './support/scan-history-fixture.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Run against a DentAYA server configured with the loopback fixture URL below.
// All account, record and write requests are intercepted. The browser renders the real UI.
const base = process.env.DENTAYA_DESKTOP_BASE_URL ?? 'http://127.0.0.1:3078';
const backend = 'http://127.0.0.1:54321';
const evidence = process.env.DENTAYA_SCREENSHOT_DIR;
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const id = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [actor, clinic, lab, academic, courier, patient, caseId, shipment, driver, thread, profile, post, scan] = Array.from({ length: 13 }, (_, index) => id(index + 1));
const user = { id: actor, email: 'test@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const now = new Date();
const day = now.toISOString().slice(0, 10);
const orgs = [
  { id: clinic, org_type: 'clinic', name: 'Örnek Diş Kliniği', demo_mode: false, country: 'TR' },
  { id: lab, org_type: 'laboratory', name: 'Örnek Dental Laboratuvar', demo_mode: false, directory_visible: true, country: 'TR' },
  { id: academic, org_type: 'academic', name: 'Örnek Eğitim Birimi', demo_mode: false, country: 'TR' },
  { id: courier, org_type: 'courier', name: 'Örnek Lojistik', demo_mode: false, country: 'TR' },
];
const patientRow = { id: patient, owning_org_id: clinic, external_ref: 'HT-014', first_name: 'Örnek', last_name: 'Hasta', consent_status: 'granted', demo_mode: false, created_at: user.created_at, updated_at: user.created_at };
const caseRow = { id: caseId, case_number: 'DY-2026-021', patient_id: patient, patient_reference: 'HT-014', clinic_org_id: clinic, lab_org_id: lab, title: '46 numara zirkonya kron', case_type: 'crown', status: 'design', priority: 'high', tooth_codes: ['46'], shade: 'A2', material: 'Zirkonya', due_date: day, demo_mode: false, created_at: user.created_at, updated_at: user.created_at };
const profileRow = { id: profile, user_id: actor, organization_id: null, kind: 'person', handle: 'test-teknisyen', display_name: 'Örnek Teknisyen', bio: 'Restorasyon tasarımı', city: 'Ankara', specialty: 'Dental CAD', website: '', avatar_path: null };
const tables = {
  profiles: [{ id: actor, full_name: 'Örnek Kullanıcı', email: user.email }],
  organizations: [...orgs,{ id:id(411), org_type:'laboratory', name:'Deneme Protez Atölyesi', demo_mode:false, directory_visible:true, country:'TR' }],
  patients: [patientRow, {...patientRow,id:id(412),first_name:'Test',last_name:'Kişi',external_ref:'HT-016'}],
  lab_profiles: [{ organization_id: lab, city: 'Ankara', district: 'Çankaya', specialties: ['Sabit protez'], services: ['Kuron'], accepts_new_cases: true, turnaround_days: 3, supported_materials: ['Zirkonya'], software_stack: ['DentAYA'], delivery_regions: ['Ankara'], verification_status: 'unverified' }],
  appointments: [
    { id: id(23), patient_id: patient, organization_id: clinic, appointment_type: 'Ölçü kontrolü', status: 'confirmed', scheduled_at: `${day}T09:30:00Z`, duration_minutes: 30, notes: 'Alt çene' },
    { id: id(26), patient_id: patient, organization_id: clinic, appointment_type: 'Kontrol', status: 'scheduled', scheduled_at: `${day}T14:00:00Z`, duration_minutes: 45, notes: 'Kontrol randevusu' },
  ],
  cases: [caseRow],
  clinic_case_finance: [{ id: id(24), case_id: caseId, patient_price: 9200, discount_amount: 500, paid_amount: 3000, currency: 'TRY', payment_status: 'partial', overhead_pct: 20, target_margin_pct: 30, updated_at: user.created_at }],
  lab_case_quotes: [{ id: id(25), case_id: caseId, amount: 3200, currency: 'TRY', status: 'sent', basis: {}, updated_at: user.created_at }],
  shipments: [{ id: shipment, case_id: caseId, from_org_id: clinic, to_org_id: lab, courier_org_id: courier, courier_driver_id: driver, courier_name: 'Örnek Kurye', tracking_code: 'DY-G-1342', status: 'pickup_requested', pickup_label: 'Klinik resepsiyon', dropoff_label: 'Laboratuvar kabul', pickup_address_text: 'Örnek Klinik / Ankara', dropoff_address_text: 'Örnek Laboratuvar / Ankara', created_at: user.created_at, updated_at: user.created_at }],
  courier_drivers: [{ id: driver, organization_id: courier, user_id: actor, full_name: 'Örnek Kurye', vehicle_type: 'car', plate: '06 TEST', status: 'active' }],
  organization_conversations: [{ id: id(899), clinic_org_id:id(900), lab_org_id:id(901), status:'active', last_message_at:user.created_at, created_at:user.created_at }, { id: thread, clinic_org_id: clinic, lab_org_id: lab, status: 'active', last_message_at: user.created_at, created_at: user.created_at }],
  organization_messages: [{ id: id(30), conversation_id: thread, sender_org_id: lab, sender_user_id: actor, sender_name: 'Örnek Teknisyen', body: '46 numaranın tarama dosyası hazır.', context_case_id: caseId, demo_mode: false, created_at: user.created_at }],
  community_profiles: [profileRow],
  community_comments: [{ id:id(995), body:'Oklüzal yüzeyin ikinci görünümünü de inceledim.', post_id:post, profile_id:id(990), created_at:user.created_at, created_by:id(991), author:{display_name:'Örnek Eğitmen'}, post:{id:post,title:'Kuron proksimal temas kontrolü',profile_id:profile,status:'published'} },
    { id:id(996), body:'OTHER_ORGANIZATION_REPLY', post_id:id(994), profile_id:id(990), created_at:user.created_at, created_by:id(991), author:{display_name:'Örnek Eğitmen'}, post:{id:id(994),title:'Başka profil',profile_id:id(997),status:'published'} }],
  community_posts: [{ id: post, profile_id: profile, kind: 'discussion', category: 'cad', author: profileRow, likes: [{ count: 0 }], comments: [{ count: 0 }], title: 'Kuron proksimal temas kontrolü', body: 'Tarama sırasında komşu yüzeyleri ve kapanışı ayrı aşamalarda kaydettim.', status: 'published', created_at: user.created_at }],
  scan_sessions: [{ id: scan, scan_ref: 'DY-T-2026-038', case_id: caseId, patient_id: patient, arch: 'lower', scan_type: 'full_arch', file_name: '601.stl', storage_bucket: 'public-demo', storage_path: '/training-scans/601.stl', scanner_brand: 'ProsthoObjects3D', captured_at: user.created_at, scan_origin: 'laboratory', scan_purpose: 'master_model', demo_mode: false }],
  design_projects: [{ id: id(37), case_id: caseId, lab_org_id: lab, source_scan_id: scan, title: 'Alt çene', restoration_type: 'Kron', tooth_codes: ['46'], material: 'Zirkonya', shade: 'A2', workflow_stage: 'scan', status: 'working', settings: { render_palette: 'natural', job_setup: { version: 1, complete: true, active_unit_id: 'unit-46', units: [{ id: 'unit-46', tooth_code: '46', anatomy_code: '46', role: 'single', design_type: 'anatomic_crown', material: 'Zirkonya', tooth_form: 'natural', morphology_style: 'balanced', attachment_type: 'none', temporary: false, notes: '' }], updated_at: null } }, margin_points: [], measurements: [], updated_at: user.created_at }],
};

const portable = new Set(['/login', '/register', '/auth', '/invite', '/workspace-entry', '/demo', '/local-aya', '/training', '/start', '/tooth-setup-preview', '/mini-game']);
const groups = process.env.DENTAYA_SCREEN_GROUPS?.split(',');
const routeLimit = process.env.DENTAYA_SCREEN_PATHS?.split(',');
const dimensions = [];
const primary = new Set(['/login', '/clinic', '/lab-home', '/academic', '/appointments', '/patients', '/lab', '/logistics', '/ai', '/local-aya', '/settings', '/design', '/scan-studio', '/messages', '/community']);
const matrices = [
  [null, 'owner', 'guest', ['/login', '/register', '/auth/recovery', '/invite', '/demo', '/local-aya', '/settings', '/tooth-setup-preview', '/mini-game']],
  [clinic, 'owner', 'clinic', ['/workspace-entry?choose=1', '/clinic', '/workspace', '/patients', '/appointments', '/cases', `/cases/${caseId}`, '/scans', '/scan-studio', '/twin', '/labs', '/finance', '/operations', '/messages', '/notifications', '/community', '/community/profile/test-teknisyen', `/community/post/${post}`, '/ai', '/settings', '/team', '/ops-health', '/pilot-flow', '/pilot-check', '/release-check', '/start']],
  [lab, 'owner', 'lab', ['/lab-home', '/lab', '/labs', '/messages', '/settings', '/design', `/design?case=${caseId}`, '/cad-library']],
  [academic, 'owner', 'academic', ['/academic', '/training', '/messages', '/community', '/settings', '/notifications', '/ai']],
  [courier, 'courier', 'courier', ['/logistics', '/logistics?view=tasks', '/logistics?view=pickups', '/logistics?view=deliveries', '/logistics?view=map', '/logistics?view=history', '/messages', '/ai', '/settings']],
  [courier, 'owner', 'dispatch', ['/logistics?view=dispatch', '/team', '/ops-health']],
];

async function installFixture(context, org, role) {
  assert.equal(new URL(base).hostname,'127.0.0.1','Use a local test server only');
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin===base ? route.continue() : route.abort('blockedbyclient');
  });
  await context.route(`${backend}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1);
    const method = request.method();
    let rows = [];
    if (url.pathname.includes('/auth/')) rows = { user: org ? user : null };
    else if (table === 'memberships' && org) rows = [{ id: id(32), user_id: actor, organization_id: org, role, status: 'active' }];
    else if (table === 'user_onboarding' && org) rows = [{ user_id: actor, organization_id: org, dismissed: true, completed: true, current_step: 1 }];
    else if (table in tables) rows = tables[table];
    else if (url.pathname.includes('/rpc/')) rows = null;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-range', 'content-type': 'application/json' };
    if (Array.isArray(rows)) {
      for (const [column, filter] of url.searchParams) {
        if (filter.startsWith('lt.')) rows = rows.filter(row => row[column]===undefined || String(row[column]) < filter.slice(3));
        if (filter.startsWith('gte.')) rows = rows.filter(row => row[column]===undefined || String(row[column]) >= filter.slice(4));
        if (filter.startsWith('neq.')) rows = rows.filter(row => String(row[column]) !== filter.slice(4));
        if (filter.startsWith('eq.')) rows = rows.filter(row => row[column] === undefined || String(row[column]) === filter.slice(3));
        if (filter.startsWith('in.(')) rows = rows.filter(row => row[column] === undefined || filter.slice(4, -1).split(',').includes(String(row[column])));
      }
      headers['content-range'] = rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0';
      if (request.headers().accept?.includes('application/vnd.pgrst.object+json')) rows = rows[0] ?? null;
    }
    await route.fulfill({ status: 200, headers, body: method === 'HEAD' ? '' : JSON.stringify(rows) });
  });
  await context.addInitScript(({ base, user, org }) => {
    if (location.origin !== base || window.top !== window) return;
    const exp = Math.floor(Date.now() / 1000) + 86400;
    if (org) {
      const jwt = btoa(JSON.stringify({ sub: user.id, exp, aud: 'authenticated', role: 'authenticated' }));
      localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${jwt}.synthetic`, refresh_token: 'desktop-fixture', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }));
    }
    localStorage.setItem('dentaya:locale:v1', 'tr');
    localStorage.setItem('dentaya:experience:v1', JSON.stringify({ motion: 'off' }));
  }, { base, user, org });
}

const results = [], pageErrors = [], permissionChecks = [];
async function verifyPermissions() {
  for (const [org, role, route, ready, forbidden] of [
    [clinic,'viewer','/clinic','.workspace-home-panels','.clinic-agenda,main a[href^="/appointments"]'],
    [academic,'viewer','/messages','.academic-replies li','.thread-row,.message-composer,main a[href^="/cases"]'],
    [clinic,'viewer','/labs','.lab-directory-select','.lab-directory-properties footer button'],
    [lab,'owner','/labs','.lab-directory-select','.lab-directory-properties footer button'],
    [lab,'viewer','/labs','.lab-directory-select','.lab-directory-properties footer button'],
    [clinic,'viewer','/patients','.patient-row','.patient-command-primary,.patient-record-actions button,main a[href^="/scan-studio"]'],
    [clinic,'viewer','/cases','.case-register-status','.case-register-primary'],
    [clinic,'viewer','/scans','.scan-history-title','.scan-history-primary'],
    [clinic,'viewer','/scan-studio','[data-scan-readonly]','[data-scan-save]'],
    [lab,'viewer','/scan-studio','[data-scan-readonly]','[data-scan-save],main a[href^="/design"]'],
    [clinic,'viewer','/appointments','.dy-workspace-access [role=alert]','.appointment-page'],
    [clinic,'assistant','/appointments','.apt-head .apt-primary','.dy-workspace-access'],
    [clinic,'dentist','/patients','.patient-command-primary','.dy-workspace-access'],
    [clinic,'assistant','/cases','.case-register-primary','.dy-workspace-access'],
    [lab,'technician','/scan-studio','[data-scan-save]','.dy-workspace-access,[data-scan-readonly]'],
    [lab,'viewer','/design','.dy-workspace-access [role=alert]','.cad-job-center'],
    [clinic,'owner','/design','.dy-workspace-access [role=alert]','.cad-job-center'],
    [academic,'owner','/patients','.dy-workspace-access [role=alert]','.patients-workspace'],
    [courier,'courier','/team','.dy-workspace-access [role=alert]','.team-workspace'],
    [courier,'owner','/finance','.dy-workspace-access [role=alert]','.finance-workspace'],
  ]) {
    const context = await browser.newContext({viewport:desktop, reducedMotion:'reduce'});
    const type = orgs.find(row=>row.id===org).org_type;
    const writes = [], appointments = [], clinicalRequests = [];
    try {
      await installFixture(context,org,role);
      const page = await context.newPage();
      page.on('pageerror',error=>pageErrors.push({group:'permissions',url:page.url(),message:error.message}));
      page.on('request',request=>{
        const path = new URL(request.url()).pathname;
        if (/^\/rest\/v1\/(appointments|cases|patients|scan_sessions|organization_conversations|rpc\/create_case_from_patient)$/.test(path)
            && ['POST','PATCH','DELETE','PUT'].includes(request.method())) writes.push(path);
        if (/^\/rest\/v1\/(organization_conversations|organization_messages|patients|cases|scan_sessions)$/.test(path)) clinicalRequests.push(path);
        if (path==='/rest/v1/appointments') appointments.push(path);
      });
      await page.goto(new URL(route,base).href,{waitUntil:'domcontentloaded'});
      await page.locator(ready).first().waitFor({timeout:15_000});
      assert.equal(await page.locator(forbidden).count(),0,forbidden);
      if (route==='/scan-studio') assert.equal(await page.locator('[data-scan-file]').count(),1);
      if (org===academic && route==='/messages') assert.deepEqual(clinicalRequests,[]);
      if (role==='viewer') assert.deepEqual(appointments,[],'No calendar data request without access');
      assert.deepEqual(writes,[],'Visiting a screen must not write a clinical record');
      permissionChecks.push({type,role,route,pass:true});
      console.log('PASS permissions',type,role,route);
    } catch(error) {
      permissionChecks.push({type,role,route,pass:false,error:error.message});
      console.error('FAIL permissions',type,role,route,error.message);
    } finally { await context.close(); }
  }
}
const browser = await chromium.launch({
  ...(process.env.DENTAYA_CHROMIUM_PATH ? { executablePath: process.env.DENTAYA_CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const desktop = { width: 1920, height: 1080 };
const mobile = { width: 430, height: 900 };
const medium = { width: 2560, height: 1440 };
const large = { width: 3840, height: 2160 };
if (evidence) await mkdir(evidence, { recursive: true });

try {
  if (!groups || groups.includes('permissions')) await verifyPermissions();
  for (const [org, role, group, routes] of matrices) {
    if(groups && !groups.includes(group)) continue;
    const context = await browser.newContext({ viewport: desktop, reducedMotion: 'reduce' });
    await installFixture(context, org, role);
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push({ group, url: page.url(), message: error.message }));
    for (const route of routes) {
      if(routeLimit && !routeLimit.includes(route)) continue;
      const target = new URL(route, base);
      const pathname = target.pathname;
      const root = '/' + pathname.split('/')[1];
      const isDesign = root === '/design' && target.searchParams.has('case');
      const key = `${group}-${root === '/design' && !isDesign ? 'cad-job-center' : root.slice(1)}${route.includes('?view=') ? `-${target.searchParams.get('view')}` : pathname.slice(root.length).replaceAll('/', '-')}`;
      try {
        await page.setViewportSize(desktop);
        const response = await page.goto(target.href, { timeout: 120_000, waitUntil: 'domcontentloaded' });
        assert.ok(response?.ok(), `HTTP ${response?.status()}`);
        const shell = page.locator('.desktop-shell');
        if (!portable.has(root)) await shell.waitFor({ timeout: 12000 });
        await page.locator('main h1, main .cad-main-header, main .scan-workspace, main .scan-stage-heading, main .workspace-entry-panel, main [role=status], main h2').first().waitFor({ timeout: 12000 });
        await page.waitForFunction(() => !document.querySelector('.dy-workspace-access[aria-busy=true], [data-loading-pending=true]'), undefined, { timeout: 12000 });
        assert.equal(new URL(page.url()).pathname, pathname, 'The expected route remains active');
        if (!portable.has(root)) assert.equal(await page.locator('.dy-workspace-access').count(), 0, 'Expected workspace is authorized');
        if (root === '/scan-studio' || isDesign) assert.equal(await page.locator('.desktop-titlebar').count(), 0, 'Workbench owns its window');
        else if (!portable.has(root)) assert.equal(await page.locator('.desktop-titlebar').count(), 1, 'One shared titlebar');
        if (root === '/scan-studio') {
          await page.locator('[data-scan-file]').setInputFiles(path.resolve('public/training-scans/608.stl'));
          await page.locator('[data-scan-triangles]').waitFor({ timeout: 30000 });
          const canvas = page.locator('.scan-canvas canvas');
          await canvas.waitFor({ timeout: 30000 });
          const directions = page.locator('.scan-camera [data-scan-view]');
          assert.ok(await directions.count()>=4,'Directional scan views');
          await directions.first().click();
          const wire = page.locator('.scan-camera [aria-pressed]');
          await wire.click();
          assert.equal(await wire.getAttribute('aria-pressed'),'true');
          await wire.click();
          await page.locator('.scan-camera button').first().click();
          const frame = await canvas.boundingBox();
          assert.ok(frame, 'Scan viewport is on screen');
          const x = frame.x + frame.width / 2, y = frame.y + frame.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + frame.height * .21, y + frame.height * .4, { steps: 15 });
          await page.mouse.up();
          await page.locator('.scan-camera button').first().click();
          await page.waitForFunction(()=>{
            const canvas=document.querySelector('.scan-canvas canvas');
            return canvas?.dataset.view==='iso' && canvas.dataset.wireframe==='false' &&
              Number(canvas.dataset.renderedFaces)===905782;
          }, undefined, {timeout:90000});
        }
        if (isDesign) {
          await page.waitForFunction(() => {
            const state = document.querySelector('[data-cad-render-state]')?.getAttribute('data-cad-render-state');
            return state && JSON.parse(state).lower?.visible;
          }, undefined, { timeout: 75000 });
        }
        if (root === '/training') {
          const drawing = page.locator('.training-canvas canvas[data-rendered-faces="351517"]');
          await drawing.waitFor({timeout: 60000});
          const tools = page.locator('.training-view-tools');
          await tools.getByRole('button',{name:'Karşı yüzden bak'}).click();
          await tools.getByRole('button',{name:'Ekrana sığdır'}).click();
          const opacity=tools.getByRole('slider');
          await opacity.press('Home');
          await page.locator('.training-canvas canvas[data-rendered-faces="0"]').waitFor();
          await opacity.press('End');
          await drawing.waitFor();
        }
        if (root==='/clinic') await page.locator('.clinic-agenda-date').waitFor();
        if (root==='/lab-home') await page.locator('#lab-design-queue').waitFor();
        if (root==='/messages' && ['clinic','lab'].includes(group)) {
          await page.locator('.message-composer').waitFor();
          assert.equal(await page.locator('.thread-row').count(),1);
          assert.ok((await page.locator('.thread-row').innerText()).includes(group==='clinic'?'Örnek Dental Laboratuvar':'Örnek Diş Kliniği'));
        }
        if (root==='/messages' && group==='academic') {
          await page.locator('.academic-replies li').waitFor();
          assert.equal(await page.locator('.academic-replies li').count(),1);
          assert.doesNotMatch(await page.locator('main').innerText(),/OTHER_ORGANIZATION_REPLY/);
        }
        if (root==='/ai' || root==='/local-aya') await page.locator('.aya-chat-composer').waitFor();
        if (root==='/academic') await page.locator('.academic-select').first().waitFor();
        await page.evaluate(()=>document.fonts.ready);
        for (const size of [desktop, medium, large, ...(primary.has(root) ? [mobile] : [])]) {
          await page.setViewportSize(size);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${size.width}×${size.height}`);
          const audit = await page.evaluate(() => {
            const controls = Array.from(document.querySelectorAll('main button,main a,main [role=button]'))
              .filter(el=>!el.closest("details:not([open])") && el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden');
            const label = el=>el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText?.trim()||el.textContent?.trim()||el.querySelector('img')?.alt||el.getAttribute('aria-labelledby');
            const composers = Array.from(document.querySelectorAll('.aya-chat-composer, .message-composer'));
            const contentBottom = document.querySelector('.desktop-content')?.getBoundingClientRect().bottom ?? innerHeight;
            const visibleComposers = composers.every(el=>{
              const box=el.getBoundingClientRect();
              return box.width>0 && box.height>0 && box.top>=0 && box.bottom <= Math.min(contentBottom,innerHeight)+1;
            });
            const brand = document.querySelector('.auth-login-brand');
            const visibleBrand = !brand || Array.from(brand.querySelectorAll('img')).some(img=>{
              const rect=img.getBoundingClientRect();
              return img.complete && img.naturalWidth>0 && rect.width>=16 && rect.height>=16;
            });
            return {
              width:innerWidth,height:innerHeight,controls:controls.length,
              disabled:controls.filter(el=>el.matches(':disabled,[aria-disabled=true]')).length,
              unnamed:controls.filter(el=>!label(el)).map(el=>el.className||el.nodeName),
              invalidLinks:controls.filter(el=>el.tagName==='A'&&['','#','javascript:void(0)'].includes(el.getAttribute('href'))).map(label),
              visibleComposers,visibleBrand,
            };
          });
          if (root==='/local-aya' || root==='/ai') {
            const composer = await page.locator('.aya-chat-composer').boundingBox();
            assert.ok(composer && composer.y + composer.height > size.height * .75 && audit.visibleComposers,
              'The AYA transcript fills the available window without displacing its composer');
          }
          dimensions.push({group,route,...audit});
          if (evidence && size !== mobile) await page.screenshot({ timeout: 120000, path: path.join(evidence, `${key}-${size.width}.png`), animations: 'disabled', style: 'nextjs-portal { display: none !important; }' });
        }
        if (isDesign) {
          await page.setViewportSize(desktop);
          await page.getByRole('button', { name: 'İş tanımı', exact: true }).click();
          const setup = page.getByRole('dialog', { name: 'CAD iş tanımı' });
          await setup.waitFor();
          await setup.getByRole('button', { name: 'Kapat', exact: true }).waitFor();
          if (evidence) await page.screenshot({ path: path.join(evidence, 'lab-design-job-setup-1920.png'), animations: 'disabled', style: 'nextjs-portal { display: none !important; }' });
          await setup.getByRole('button', { name: 'Kapat', exact: true }).click();
          await setup.waitFor({ state: 'hidden' });
        }
        await page.setViewportSize(desktop);
        const title = await page.locator('main h1').first().textContent({ timeout: 1500 }).catch(() => '');
        if (root==='/clinic') {
          const today = await page.locator('.clinic-agenda-date').getAttribute('datetime');
          await page.locator('.clinic-date-controls button').last().click();
          const calendar=page.locator('.clinic-agenda a[href^="/appointments?day="]');
          await calendar.waitFor();
          const selected = new URL(await calendar.getAttribute('href'),base).searchParams.get('day');
          assert.notEqual(selected,today);
          await calendar.click();
          await page.waitForFunction(selected=>document.querySelector('input[type=date]')?.value===selected,selected);
        }
        if (root==='/labs' || root==='/patients') await checkRowNavigation(page.locator('main'));
        if (root==='/labs') await checkLabDirectory({page,base,backend,clinic,lab,actor,thread,group});
        if (root==='/scans') await checkScanHistory({page,base,backend,evidence,record:tables.scan_sessions[0],id,actor});
        if (root==='/academic') {
          await checkRowNavigation(page.locator('main'));
          const options=page.locator('.academic-select'), count = await options.count();
          assert.ok(count>=2);
          await options.first().focus();
          await page.keyboard.press('ArrowDown');
          assert.equal(await options.nth(1).getAttribute('aria-pressed'),'true');
          await page.locator('.academic-filters input[type=checkbox]').check();
          assert.ok(await options.count()>0 && await options.count()<=count);
          await page.locator('.academic-filters input[type=search]').fill('608');
          assert.ok(await options.count()>=1);
          await page.locator('.academic-filters input[type=search]').fill('no-match-00000');
          assert.equal(await options.count(),0);
          assert.equal(await page.locator('.academic-reader a').count(),0);
          await page.locator('.academic-filters button').click();
          assert.equal(await options.count(),count);
        }
        if (root==='/messages' && group==='academic') {
          await page.locator('.academic-replies header button').click();
          await page.locator('.academic-replies section[aria-busy=false] li a').click();
          await page.waitForURL(base+'/community/post/'+post);
        }
        if (root==='/messages' && ['clinic','lab'].includes(group)) {
          await page.goto(base+'/messages?conversation='+id(899),{waitUntil:'domcontentloaded'});
          await page.locator('.thread-row').first().waitFor();
          assert.equal(await page.locator('.thread-row[aria-pressed=true],.message-composer').count(),0, 'Foreign links must not select another conversation');
        }
        if (root==='/lab-home') {
          assert.ok(await page.locator('main a[href="/design"]').count());
          await page.locator('[aria-labelledby="lab-design-queue"]').getByText(caseRow.case_number,{exact:true}).waitFor();
        }
        const checks = dimensions.filter(item=>item.route===route && item.group===group && item.width>=1920);
        assert.equal(checks.length,3);
        assert.ok(checks.every(item=>item.visibleBrand),'The active account logo must render at a readable size');
        assert.ok(checks.every(item=>item.visibleComposers),'Composer must remain visible on all desktops');
        assert.ok(checks.every(item=>!item.invalidLinks.length),'Empty links have no action');
        assert.ok(checks.every(item=>!item.unnamed.length),'Interactive controls require an accessible name');
        results.push({ group, route, title: title?.trim(), pass: true });
        console.log(`PASS ${group} ${route}`);
      } catch (error) {
        results.push({ group, route, pass: false, error: String(error.message).split('\n')[0] });
        console.error(`FAIL ${group} ${route}: ${error.message}`);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  if (evidence) await writeFile(path.join(evidence, 'screen-results.json'), JSON.stringify({ results, permissionChecks, pageErrors, dimensions }, null, 2));
}
assert.ok(results.length+permissionChecks.length>0,'No matching screens');
assert.ok(permissionChecks.every(item=>item.pass),'Role/route checks failed');
assert.equal(pageErrors.length, 0, JSON.stringify(pageErrors));
assert.ok(results.every(result => result.pass), `${results.filter(result => result.pass).length}/${results.length} route checks passed`);

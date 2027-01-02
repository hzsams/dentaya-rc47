import { browserServerArgs } from './support/browser-server.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Real application routes, with synthetic Supabase HTTP responses only. The CAD
// geometry/save lifecycle is exercised separately by verify-cad-daily-browser.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.DENTAYA_DESKTOP_BASE_URL || 'http://127.0.0.1:3064';
const screenshotDirectory = process.env.DENTAYA_SCREENSHOT_DIR || '/workspace/dentaya-desktop-ui-validation';
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = { user: id(1), clinic: id(2), lab: id(3), patient: id(4), case: id(5), conversation: id(6) };
const timestamp = '2026-10-20T08:00:00.000Z';
const user = { id: ids.user, email: 'desktop-shell@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: timestamp };
const patient = { id: ids.patient, owning_org_id: ids.clinic, external_ref: 'SYNTHETIC-DESKTOP', first_name: 'Sentetik', last_name: 'Hasta', date_of_birth: null, sex: null, phone: null, email: null, blood_group: null, allergy_notes: null, medical_notes: null, dental_notes: null, consent_status: 'pending', demo_mode: false, created_at: timestamp };
const caseRow = { id: ids.case, case_number: 'DESKTOP-ONLY-001', clinic_org_id: ids.clinic, lab_org_id: ids.lab, patient_id: ids.patient, patient_reference: patient.external_ref, title: 'Sentetik masaüstü vakası', case_type: 'crown', priority: 'high', status: 'design', tooth_codes: ['11'], material: 'Zirconia', shade: 'A2', due_date: '2026-10-21', updated_at: timestamp };
// Menu navigation exercises opening an existing job. The dedicated job center
// test independently covers the single write after choosing a brand new case.
const savedProject = { id:id(48), case_id:ids.case, lab_org_id:ids.lab, source_scan_id:null, title:caseRow.title,
  restoration_type:'crown', tooth_codes:['11'], material:'Zirconia', shade:'A2', workflow_stage:'scan',
  status:'working', updated_at:timestamp, margin_points:[], measurements:[],
  settings:{job_setup:{version:1, complete:true, active_unit_id:'unit-11', units:[{
    id:'unit-11', tooth_code:'11', anatomy_code:'11', role:'single', design_type:'anatomic_crown',
    material:caseRow.material, tooth_form:'natural', morphology_style:'balanced',
    attachment_type:'none', temporary:false, notes:''
  }]}} };
const organizations = [{ id: ids.clinic, name: 'Sentetik Masaüstü Kliniği', org_type: 'clinic', demo_mode: false, country: 'TR' }, { id: ids.lab, name: 'Sentetik Laboratuvar', org_type: 'laboratory', demo_mode: false, country: 'TR' }];
const finance = { id: id(7), case_id: ids.case, patient_price: 1250.5, discount_amount: 0, paid_amount: 250, currency: 'EUR', payment_status: 'partial', overhead_pct: 20, target_margin_pct: 35, notes: null, updated_at: timestamp };
const conversation = { id: ids.conversation, clinic_org_id: ids.clinic, lab_org_id: ids.lab, status: 'active', last_message_at: timestamp, clinic_last_read_at: timestamp, lab_last_read_at: timestamp, created_at: timestamp };
const messages = Array.from({ length: 36 }, (_, index) => ({ id: id(100 + index), conversation_id: ids.conversation, sender_user_id: ids.user, sender_org_id: ids.lab, sender_name: 'Sentetik Teknisyen', sender_role: 'technician', body: `Sentetik çalışma mesajı ${String(index + 1).padStart(2, '0')}`, context_case_id: null, demo_mode: false, created_at: new Date(Date.parse(timestamp) + index * 1000).toISOString() }));
const errors = [], interceptedWrites = [], checks = [], layoutSamples = [];
// A clinic owner can navigate to these routes. CAD and training belong to other workspaces.
const clinicDestinations = [
  '/clinic','/workspace','/patients','/appointments','/cases','/scans','/scan-studio','/twin','/labs','/finance',
  '/operations','/logistics','/messages','/notifications','/community','/ai','/settings',
  '/team','/ops-health','/pilot-flow','/pilot-check','/release-check',
];
const searchToggle = '.workspace-navigation-controls button[aria-controls="desktop-module-menu"]';
let browser, server, serverExit = null, logs = '', debugPage;

async function installFixture(context, authenticated = true, { locale = 'tr', theme = 'midnight', organizationType = 'clinic', emptyCases = false, role = () => 'owner' } = {}) {
  context.on('page', page => {
    page.setDefaultTimeout(30_000);
    page.on('pageerror', error => errors.push({ url: page.url(), error: error.message }));
    page.on('console', message => {
      if (/hydration|Maximum update depth|unique "key"|useEffect must not return|destroy is not a function/i.test(message.text())) errors.push({ url: page.url(), error: message.text() });
    });
  });
  await context.route(/\/(?:auth|rest)\/v1\//, async route => {
    const request = route.request(), url = new URL(request.url()), table = url.pathname.split('/').at(-1), method = request.method();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range', 'content-type': 'application/json' };
    if (method === 'OPTIONS') { await route.fulfill({ status: 200, headers, body: '{}' }); return; }
    let rows = [];
    if (url.pathname.includes('/auth/')) rows = authenticated ? { user } : { user: null };
    else {
      if (!['GET', 'HEAD'].includes(method)) interceptedWrites.push({
        table, method, payload: request.postDataJSON(),
        project: url.searchParams.get('id'), version: url.searchParams.get('updated_at')
      });
      if (table === 'memberships') rows = authenticated ? [{ id: id(8), organization_id: organizationType === 'laboratory' ? ids.lab : ids.clinic, user_id: ids.user, role: role(), status: 'active' }] : [];
      else if (table === 'profiles') rows = [{ id: ids.user, full_name: 'Sentetik Kullanıcı', email: user.email, phone: '' }];
      else if (table === 'organizations') rows = organizations.filter(row => !url.searchParams.get('id')?.startsWith('eq.') || url.searchParams.get('id') === `eq.${row.id}`);
      else if (table === 'user_preferences') rows = [{ theme, motion_level: 'reduced', compact_mode: false, surface_style: 'soft', font_scale: 'normal', custom_accent: null, use_custom_accent: false }];
      else if (table === 'user_onboarding') rows = [{ user_id: ids.user, organization_id: ids.clinic, completed: true, dismissed: true, current_step: 1 }];
      else if (table === 'patients') rows = [patient];
      else if (table === 'cases') rows = emptyCases ? [] : [
        organizationType==='laboratory' && url.searchParams.get('select')?.includes('projects:') ? {...caseRow,projects:savedProject} : caseRow
      ];
      else if (table === 'design_projects' && organizationType==='laboratory' && !emptyCases) rows=[savedProject];
      else if (table === 'clinic_case_finance') rows = [finance];
      else if (table === 'lab_case_quotes') rows = [{ id: id(9), case_id: ids.case, amount: 300, currency: 'EUR', status: 'sent', notes: null, basis: {}, updated_at: timestamp }];
      else if (table === 'organization_conversations') rows = [conversation];
      else if (table === 'organization_messages') rows = [...messages].reverse();
      if (Array.isArray(rows)) {
        const status = url.searchParams.get('status'), priority = url.searchParams.get('priority');
        if (status?.startsWith('eq.')) rows = rows.filter(row => row.status === status.slice(3));
        if (priority?.startsWith('eq.')) rows = rows.filter(row => row.priority === priority.slice(3));
        if (url.searchParams.has('due_date')) {
          const filter = url.searchParams.get('due_date'), value = filter.slice(3);
          rows = rows.filter(row => filter.startsWith('lt.') ? row.due_date < value : row.due_date === value);
        }
        headers['content-range'] = rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0';
      }
    }
    if (request.headers().accept?.includes('application/vnd.pgrst.object+json')) rows = Array.isArray(rows) ? rows[0] ?? null : rows;
    // Every write is fulfilled locally. The assertions below allow only the
    // existing automatic conversation read receipt and onboarding progress sync, never a record submission.
    await route.fulfill({ status: 200, headers, body: method === 'HEAD' ? '' : JSON.stringify(rows) });
  });
  await context.addInitScript(({ authenticated, user, locale, theme }) => {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    if (authenticated) {
      const exp = Math.floor(Date.now() / 1000) + 86400, payload = btoa(JSON.stringify({ sub: user.id, exp, aud: 'authenticated', role: 'authenticated' }));
      localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.synthetic`, refresh_token: 'synthetic', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }));
    }
    if (!sessionStorage.getItem('desktop-shell-fixture-seeded')) {
      localStorage.setItem('dentaya:locale:v1', locale);
      localStorage.setItem('dentaya:preferences', JSON.stringify({ theme, motion_level: 'reduced', compact_mode: false, surface_style: 'soft', font_scale: 'normal', custom_accent: null, use_custom_accent: false }));
      localStorage.setItem('dentaya:workspace-chrome-v1', JSON.stringify({ compact: true, navigation: true, reducedMotion: true }));
      localStorage.setItem('dentaya:experience:v1', JSON.stringify({ motion: 'reduced' }));
      // Keep a legacy preference to verify that it cannot revive canned replies.
      localStorage.setItem('dentaya:aya-response-mode', 'core');
      sessionStorage.setItem('desktop-shell-fixture-seeded', 'true');
    }
  }, { authenticated, user, locale, theme });
}

async function ready(page, route) {
  await page.goto(`${base}${route}`);
  await page.locator('.desktop-shell').waitFor();
  await page.locator('h1').first().waitFor();
  assert.equal(await page.locator('[data-loading-reading]').count(),0,'Ready routes have no mandatory reading overlay');
  if (route === '/patients') await page.locator('.patient-card').waitFor();
  if (route === '/appointments') await page.locator('.planner-week>button').last().waitFor();
  if (route === '/finance') await page.locator('.finance-case').waitFor();
  if (route === '/messages') await page.locator('.message-bubble').last().waitFor();
  if (route === '/ai') await page.locator('#aya-local-message').waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function layout(page, route, viewport, { mobile = false } = {}) {
  await page.setViewportSize(viewport);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const node of document.querySelectorAll('.desktop-content,.module-content')) node.scrollTop = 0;
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('.desktop-titlebar').count(), 1, `${route}: one shared application titlebar`);
  assert.equal(await page.locator('.desktop-statusbar').count(), 1, `${route}: one shared statusbar`);
  assert.equal(await page.locator('.desktop-document').count(), 1, `${route}: one workspace document`);
  assert.equal(await page.locator('h1').count(), 1, `${route}: one page heading`);
  const brand = await page.locator('.desktop-brand img:visible').first().boundingBox();
  assert.ok(brand && brand.width > 20 && brand.height > 10, `${route}: the selected DentAYA brand remains visible`);
  const bounds = await page.evaluate(() => {
    const rect = selector => {
      const node = document.querySelector(selector);
      if (!node || getComputedStyle(node).display === 'none') return null;
      const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
      return { left, top, right, bottom, width, height };
    };
    return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight, titlebar: rect('.desktop-titlebar'), document: rect('.desktop-document'), statusbar: rect('.desktop-statusbar'), content: rect('.desktop-content'), navigation: rect('.module-navigation'), module: rect('.module-content') };
  });
  const description = `${route} ${viewport.width}×${viewport.height}: ${JSON.stringify(bounds)}`;
  assert.ok(bounds.documentWidth <= bounds.width + 1, `No horizontal document overflow: ${description}`);
  for (const name of ['titlebar', 'statusbar', 'content']) {
    assert.ok(bounds[name] && bounds[name].left >= -1 && bounds[name].right <= bounds.width + 1, `${name} fits the screen: ${description}`);
  }
  if (!mobile) {
    assert.ok(Math.abs(bounds.titlebar.height - 42) <= 1, `Desktop application titlebar is 42px: ${description}`);
    assert.ok(Math.abs(bounds.statusbar.height - 26) <= 1, `Desktop application statusbar is 26px: ${description}`);
    assert.ok(bounds.documentHeight <= bounds.height + 1, `Desktop work scrolls inside its panels: ${description}`);
    assert.ok(bounds.content.top >= bounds.titlebar.bottom - 1 && bounds.content.bottom <= bounds.statusbar.top + 1, `Content stays between application chrome: ${description}`);
    assert.ok(bounds.statusbar.bottom <= bounds.height + 1, `Status remains on screen: ${description}`);
    assert.ok(bounds.navigation && Math.abs(bounds.navigation.width - Math.min(242,Math.max(202,viewport.width*.112))) <= 1, `Expanded module rail fits the viewport: ${description}`);
  }
  if (bounds.module) assert.ok(bounds.module.left >= -1 && bounds.module.right <= bounds.width + 1, `Real module fits horizontally: ${description}`);
  layoutSamples.push({ route, viewport, ...bounds });
  await page.screenshot({ path: path.join(screenshotDirectory, `RC65_Desktop_${route.slice(1)}_${viewport.width}.png`), animations: 'disabled', caret: 'initial', style: 'nextjs-portal{visibility:hidden!important}' });
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(screenshotDirectory, `RC65_${name}.png`), animations: 'disabled', caret: 'initial', style: 'nextjs-portal{visibility:hidden!important}' });
}

async function folderNavigation(page) {
  const modules = page.locator(searchToggle);
  assert.equal(await modules.count(), 1);
  const trigger = await modules.boundingBox();
  assert.ok(trigger && trigger.x < 180 && trigger.y < 80, 'The module command is at the start of the rail');
  const folder = page.locator('#workspace-module-links .workspace-scan-folder');
  const studioLink = page.locator('#workspace-scan-links a[href="/scan-studio"]');
  await folder.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await folder.getAttribute('aria-expanded'), 'false');
  assert.equal(await studioLink.isVisible(), false);
  await page.keyboard.press('ArrowRight');
  assert.equal(await studioLink.isVisible(), true);
  assert.equal(await studioLink.getAttribute('target'), null, 'Ordinary browsers keep their own document');
  await page.keyboard.press('ArrowRight');
  assert.ok(await studioLink.evaluate(link => link === document.activeElement));
  await page.keyboard.press('ArrowLeft');
  assert.ok(await folder.evaluate(button => button === document.activeElement));
  const links = page.locator('#workspace-module-links a');
  await links.first().focus();
  await page.keyboard.press('ArrowDown');
  assert.ok(await links.nth(1).evaluate(link => link === document.activeElement));
  await page.keyboard.press('End');
  assert.ok(await links.last().evaluate(link => link === document.activeElement));
  await page.keyboard.press('Home');
  assert.ok(await links.first().evaluate(link => link === document.activeElement));
  await modules.click();
  const menu = page.locator('.desktop-module-menu');
  const search = menu.getByRole('searchbox');
  await search.fill('');
  const system = menu.locator('button[data-folder-id="workspace/tools/system"]');
  const patient = menu.locator('a[href="/patients"][aria-current="page"]');
  await patient.waitFor();
  assert.equal(await menu.locator('.desktop-module-tree').evaluate(node => node.tagName), 'UL');
  await system.focus();
  if (await system.getAttribute('aria-expanded') === 'true') await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  assert.equal(await system.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('ArrowRight');
  assert.ok(await system.evaluate(node => node !== document.activeElement && node.closest('li').contains(document.activeElement)));
  await page.keyboard.press('ArrowLeft');
  assert.ok(await system.evaluate(node => node === document.activeElement));
  const controls = menu.locator('[data-module-control]:visible');
  await page.keyboard.press('End');
  assert.ok(await controls.last().evaluate(node => node === document.activeElement));
  await page.keyboard.press('Home');
  assert.ok(await controls.first().evaluate(node => node === document.activeElement));
  const destinations = await menu.locator('a.desktop-module-leaf').evaluateAll(nodes => nodes.map(node => node.pathname).sort());
  assert.deepEqual(destinations, [...clinicDestinations].sort(), 'All clinic owner routes appear exactly once');
  assert.equal(await menu.locator('a[href="/ai?module=patients"]').count(), 1);
  assert.match(await menu.locator('a[href="/operations"]').textContent(), /İş takibi/);
  await system.click();
  assert.equal(await system.getAttribute('aria-expanded'), 'false');
  await search.fill('RC Kontrolü');
  await menu.locator('a[href="/release-check"]').waitFor();
  assert.equal(await system.getAttribute('aria-expanded'), 'true', 'Search exposes authorized system destinations');
  assert.equal(await menu.locator('a.desktop-module-leaf:visible').count(), 1);
  assert.equal(await patient.isVisible(), false);
  await screenshot(page, 'Module_Folders_Nested_Search');
  await search.fill('');
  assert.equal(await system.getAttribute('aria-expanded'), 'false', 'Clearing search restores the fold');
  await search.fill('DentAYA CAD');
  await menu.locator('.module-no-results').waitFor();
  assert.equal(await menu.locator('a[href="/design"]').count(), 0, 'Search cannot expose lab CAD to clinics');
  await search.fill('Randevular');
  await menu.locator('a[href="/appointments"]').click();
  await page.waitForURL('**/appointments');
  await page.locator('.planner-week>button').last().waitFor();
  await menu.waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, '/appointments', 'Selecting a nested leaf opens the real appointments module');
  await modules.click();
  await menu.waitFor({ state: 'visible' });
  assert.equal(await search.inputValue(), '', 'An actual pathname change clears the previous module search');
  assert.equal(await menu.locator('a[href="/appointments"][aria-current="page"]').isVisible(), true, 'The newly active appointment leaf is visible after reopening');
  await screenshot(page, 'Module_Folders_Desktop');
  await search.fill('Mesajlar');
  await menu.locator('a[href="/messages"]').click();
  await page.waitForURL('**/messages');
  await page.locator('.message-composer textarea').waitFor();
  await menu.waitFor({ state: 'hidden' });
  await modules.click();
  await menu.waitFor({ state: 'visible' });
  assert.equal(await search.inputValue(), '', 'Cross-folder leaf navigation clears the old search without manual clearing');
  assert.equal(await menu.locator('a[href="/messages"][aria-current="page"]').isVisible(), true, 'The actual new destination remains visible and current after reopening');
  await search.fill('RC Kontrolü');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await modules.click();
  await menu.waitFor({ state: 'visible' });
  assert.equal(await search.inputValue(), 'RC Kontrolü', 'Reopening on the same pathname preserves the current search');
  await search.fill('');
  assert.equal(await system.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  checks.push('Clinic owner route inventory, permission boundaries, rail and tree keyboard navigation, nested search and preserved folds');
}

async function mobileFolderNavigation(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.workspace-mobile-search').click();
  const menu = page.locator('.desktop-module-menu');
  await menu.waitFor({ state: 'visible' });
  assert.equal(await menu.evaluate(node => node.matches(':modal')), true, 'Mobile opens the same native folder dialog');
  const bounds = await menu.boundingBox();
  assert.ok(bounds && bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= 391 && bounds.y + bounds.height <= 845, 'Mobile folder menu stays within the viewport');
  await menu.locator('input[type="search"]').fill('Mesajlar');
  await menu.locator('a[href="/messages"]').waitFor({ state: 'visible' });
  await screenshot(page, 'Module_Folders_Mobile');
  await menu.locator('a[href="/messages"]').click();
  await page.waitForURL('**/messages');
  await page.locator('.message-composer textarea').waitFor();
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.workspace-mobile-search').isVisible(), true, 'The mobile module button remains available after leaf navigation');
  checks.push('390px mobile native folder menu fits viewport, nested search and real Messages leaf navigation');
}

async function cadFolderNavigation(context) {
  const page = await context.newPage(); debugPage = page;
  await page.goto(`${base}/design`);
  await page.locator('.cad-job-center').waitFor();
  assert.equal(await page.locator('.desktop-titlebar').count(), 1, 'The job center keeps the laboratory navigation');
  await page.locator('.cad-job-center').getByRole('link',{name:'Tasarımı aç',exact:true}).click();
  await page.waitForURL('**/design?case=' + ids.case);
  const trigger = page.locator('.cad-main-header .cad-module-command');
  await trigger.waitFor({ state: 'visible' });
  await page.locator('.cad-object-panel').waitFor();
  assert.equal(await page.locator('.cad-job-overlay').count(), 0, 'A confirmed case must open without the job setup dialog');
  assert.equal(await page.locator('.desktop-titlebar').count(), 0, 'CAD retains its existing header without shared application chrome');
  assert.equal(await page.locator('.module-navigation').count(), 0, 'CAD receives no extra module sidebar');
  await trigger.click();
  const menu = page.locator('.desktop-module-menu');
  await menu.waitFor({ state: 'visible' });
  assert.equal(await menu.evaluate(node => node.matches(':modal')), true, 'The existing CAD module command opens the shared native folder dialog');
  await menu.locator('input[type="search"]').fill('DentAYA CAD');
  assert.equal(await menu.locator('a[href="/patients"]').count(), 0);
  await menu.locator('a[href="/design"]').waitFor({ state: 'visible' });
  await screenshot(page, 'Module_Folders_CAD');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.cad-module-command'));
  await page.keyboard.press('Alt+m');
  await menu.waitFor({ state: 'visible' });
  await menu.locator('input[type="search"]').fill('İş Yöneticisi');
  assert.equal(interceptedWrites.filter(write => write.table === 'design_projects').length, 0, 'Opening the menu cannot create or save a job');
  await menu.locator('a[href="/lab"]').click();
  await page.waitForURL('**/lab');
  // CAD module navigation is a save-and-exit operation. Permit exactly
  // that write, with the optimistic version and the unchanged selected unit.
  const saves = interceptedWrites.filter(write => write.table === 'design_projects');
  assert.equal(saves.length, 1);
  const [exitSave] = saves;
  assert.equal(exitSave.method, 'PATCH');
  assert.equal(exitSave.project, 'eq.' + savedProject.id);
  assert.equal(exitSave.version, 'eq.' + savedProject.updated_at);
  assert.equal(exitSave.payload.updated_by, ids.user);
  for (const key of ['status','workflow_stage','source_scan_id','tooth_codes','margin_points','measurements','material','shade','restoration_type']) {
    assert.deepEqual(exitSave.payload[key], savedProject[key], key);
  }
  assert.equal(exitSave.payload.settings.job_setup.complete, true);
  assert.deepEqual(exitSave.payload.settings.job_setup.units, savedProject.settings.job_setup.units);
  assert.equal(exitSave.payload.settings.cad_workspace, undefined);
  await page.locator('.desktop-titlebar').waitFor();
  await menu.waitFor({ state: 'hidden' });
  checks.push('existing CAD module command shares folder menu; CAD retains its own header and no sidebar; CAD Escape focus and Alt+M; real lab work manager navigation');
  return exitSave;
}

async function contextualAyaNavigation() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    let role = 'owner';
    await installFixture(context, true, { role: () => role });
    await context.addInitScript(() => {
      const calls = [];
      window.ayaModuleFixtureCalls = calls;
      window.dentayaDesktop = {
        onOpenPreferences: () => () => {},
        localAyaStatus: async () => ({ok:true,models:[{name:'fixture-local',size:1000}],progress:{running:false,status:'ready',completed:0,total:0}}),
        localAyaChat: async input => {
          calls.push(input);
          if (input.prompt === 'Randevuları aç') return {ok:true,output:'Randevular ekranına geçebilirsin.',openModuleId:'appointments'};
          if (input.prompt === 'Yeni randevu başlat') return {ok:true,output:'Yeni randevu formunu açabilirsin.',openModuleId:'new-appointment-draft'};
          if (input.prompt === 'Özel kaydı aç') return {ok:true,output:'Geçersiz hedef önerisi.',openModuleId:'cases/PRIVATE_RECORD'};
          return {ok:true,output:'Fixture local reply',workingMemory:input.task==='memory'?input.workingMemory:undefined};
        },
        localAyaCancel: async () => ({ok:true}),
      };
    });
    const page = await context.newPage(); debugPage = page;
    await page.goto(`${base}/cases/${ids.case}?private=PRIVATE_QUERY`);
    const caseAya = 'a[href="/ai?module=cases"]';
    await page.locator(`#workspace-module-links ${caseAya}`).waitFor();
    assert.equal(await page.locator(`#workspace-module-links ${caseAya}`).count(),1);
    await page.locator(searchToggle).click();
    const menu = page.locator('.desktop-module-menu');
    await menu.locator('input[type="search"]').fill('AYA AI');
    await menu.locator(caseAya).click();
    await page.waitForURL('**/ai?module=cases');

    const chat = page.locator('.aya-conversation-shell');
    const send = chat.locator('.aya-chat-composer button[type="submit"]');
    await chat.locator('.aya-status--model').waitFor();
    assert.match(await chat.locator('.aya-module-context').textContent(), /Vakalar/);
    assert.equal(await chat.locator('.aya-chat-header a').first().getAttribute('href'),'/cases');
    await chat.locator('#aya-local-message').fill('Bu modülde yeni bir iş kaydını nasıl açarım?');
    await send.click();
    await chat.locator('.aya-message--assistant').waitFor();
    await page.waitForFunction(() => window.ayaModuleFixtureCalls.some(call => call.task === 'memory'));
    const calls = await page.evaluate(() => window.ayaModuleFixtureCalls);
    assert.equal(calls[0].moduleId,'cases');
    assert.equal(calls[0].agent,false);
    assert.equal(calls[0].allowModuleActions,true);
    assert.equal(calls.find(call => call.task === 'memory').moduleId,undefined);
    assert.equal(calls.find(call => call.task === 'memory').allowModuleActions,undefined);
    assert.ok(!JSON.stringify(calls).includes(ids.case),'The case record identifier never enters AYA IPC');
    assert.doesNotMatch(JSON.stringify(calls),/PRIVATE_QUERY|DESKTOP-ONLY-001/);

    await chat.getByRole('button',{name:'Sohbet ayarları',exact:true}).click();
    await chat.getByRole('button',{name:'Yerel yanıtı test et',exact:true}).click();
    await chat.locator('.aya-diagnostic-result').waitFor();
    assert.equal(await page.evaluate(() => window.ayaModuleFixtureCalls.at(-1).moduleId),undefined,'Model diagnostics omit the source module');
    assert.equal(await page.evaluate(() => window.ayaModuleFixtureCalls.at(-1).allowModuleActions),undefined,'Model diagnostics cannot propose module actions');
    await chat.getByRole('link',{name:'Genel AYA',exact:true}).click();
    await page.waitForURL('**/ai');
    await chat.locator('.aya-chat-header a[href="/clinic"]').waitFor();

    await ready(page, '/patients');
    await page.locator(searchToggle).waitFor();
    await page.keyboard.press('Control+k');
    await menu.getByRole('searchbox').fill('AYA AI');
    await menu.locator('a[href="/ai?module=patients"]').click();
    await page.waitForURL('**/ai?module=patients');
    await chat.locator('.aya-chat-header a[href="/patients"]').waitFor();

    await chat.locator('.aya-status--model').waitFor();
    await chat.locator('#aya-local-message').fill('Randevuları aç');
    await send.click();
    const openAppointments=chat.getByRole('button',{name:'Randevular ekranını aç',exact:true});
    await openAppointments.waitFor();
    assert.equal(new URL(page.url()).search,'?module=patients','A reply cannot navigate before a user action');
    await page.evaluate(() => window.addEventListener('dentaya:before-navigation',event=>event.preventDefault(),{once:true}));
    await openAppointments.click();
    assert.equal(new URL(page.url()).search,'?module=patients','AYA module actions respect the navigation guard');
    await openAppointments.click();
    await page.waitForURL('**/appointments');
    await page.locator('#workspace-module-links a[href="/ai?module=appointments"]').click();
    await page.waitForURL('**/ai?module=appointments');
    await chat.locator('.aya-message--assistant').filter({hasText:'Randevular ekranına geçebilirsin.'}).waitFor();
    assert.equal(await chat.locator('.aya-module-action').count(),0,'An approved or restored reply has no stale action');
    await chat.locator('.aya-status--model').waitFor();
    await chat.locator('#aya-local-message').fill('Özel kaydı aç');
    await send.click();
    await chat.locator('.aya-message--assistant').filter({hasText:'Geçersiz hedef önerisi.'}).waitFor();
    assert.equal(await chat.locator('.aya-module-action').count(),0,'An IPC result cannot create an action for a record or external URL');

    await chat.locator('#aya-local-message').fill('Yeni randevu başlat');
    await send.click();
    const openDraft=chat.getByRole('button',{name:'Yeni randevu formunu aç',exact:true});
    await openDraft.waitFor();
    assert.equal(new URL(page.url()).pathname,'/ai');
    await openDraft.click();
    const draft=page.getByRole('dialog',{name:'Randevu formu',exact:true});
    await draft.waitFor();
    await page.waitForURL('**/appointments');
    assert.equal(await draft.getByLabel('Hasta',{exact:true}).inputValue(),'','AYA cannot choose a patient');
    assert.equal(interceptedWrites.filter(write=>write.table==='appointments').length,0,'Opening a form submits no appointment');
    await page.keyboard.press('Escape');
    await draft.waitFor({state:'hidden'});
    await page.goto(`${base}/appointments?aya-draft=unapproved`);
    await page.waitForURL('**/appointments');
    assert.equal(await draft.count(),0,'A URL without the in-process approval cannot open the form');

    role = 'viewer';
    await page.goto(`${base}/ai?module=appointments`);
    await chat.locator('.aya-status--model').waitFor();
    await chat.locator('#aya-local-message').fill('Yeni randevu başlat');
    await send.click();
    await chat.locator('.aya-message--assistant').filter({hasText:'Yeni randevu formunu açabilirsin.'}).last().waitFor();
    assert.equal(await openDraft.count(),0,'A synthetic IPC response cannot offer a read-only member a draft');
    await page.goto(`${base}/appointments?aya-draft=unapproved`);
    await page.locator('.dy-workspace-access [role=alert]').waitFor();
    assert.equal(await draft.count(),0,'Read-only members cannot open a draft through AYA or a direct URL');

    await page.goto(`${base}/ai?module=patients&module=appointments`);
    await chat.locator('.aya-chat-header a[href="/clinic"]').waitFor();
    assert.equal(await chat.getByRole('link',{name:'Genel AYA',exact:true}).count(),0,'An ambiguous module URL opens the general chat');
    checks.push('contextual AYA navigation, canonical module only at synthetic IPC, diagnostic and memory isolation, guarded navigation, explicit appointment draft with empty patient and no submission, URL replay protection');
  } finally {
    await context.close();
  }
}

async function keyboardAndPreferences(page) {
  const modules = page.locator(searchToggle);
  await modules.focus();
  await page.keyboard.press('Alt+m');
  const moduleMenu = page.locator('.desktop-module-menu');
  await moduleMenu.waitFor({ state: 'visible' });
  assert.equal(await moduleMenu.evaluate(node => node.matches(':modal')), true, 'Application module menu uses the native modal layer');
  const moduleSearch = moduleMenu.locator('input[type="search"]');
  assert.equal(await moduleSearch.evaluate(node => node === document.activeElement), true, 'Alt+M focuses module search');
  await moduleSearch.fill('Hastalar');
  await moduleMenu.locator('a[href="/patients"]').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await moduleMenu.waitFor({ state: 'hidden' });
  await page.waitForFunction(selector => document.activeElement?.matches(selector), searchToggle);
  assert.equal(await modules.evaluate(node => node === document.activeElement), true, 'Module menu Escape restores its trigger');
  const launcher = page.locator('.desktop-preferences');
  assert.equal(await launcher.count(), 1, 'One preference command is visible');
  await page.keyboard.press('Alt+m');
  await moduleMenu.waitFor({ state: 'visible' });
  await page.evaluate(() => new Promise(resolve => {
    const menu = document.querySelector('.desktop-module-menu');
    menu.addEventListener('close', () => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), { once: true });
    menu.close();
    document.querySelector('.desktop-preferences').focus();
  }));
  assert.equal(await launcher.evaluate(node => node === document.activeElement), true, 'A queued module-menu close preserves focus moved to the launcher in the same task');
  await launcher.focus();
  await page.keyboard.press('Control+k');
  await moduleMenu.waitFor();
  assert.equal(await page.locator('dialog:modal').count(), 1, 'Ctrl+K has a single navigation owner');
  assert.ok(await moduleSearch.evaluate(input => input === document.activeElement));
  await moduleSearch.fill('Hastalar');
  await page.keyboard.press('ArrowDown');
  assert.ok(await moduleMenu.locator('a[href="/patients"]').evaluate(link => link === document.activeElement));
  await page.keyboard.press('Escape');
  await moduleMenu.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.desktop-preferences'));
  assert.ok(await launcher.evaluate(node => node === document.activeElement), 'Escape restores the original trigger');
  await page.keyboard.press('Control+,');
  const preferences = page.getByRole('dialog', { name: 'Görünüm ve tercihler', exact: true });
  await preferences.waitFor();
  assert.equal(await preferences.evaluate(node => node.matches(':modal')), true, 'Preferences use the native modal layer');
  const preferenceTabs=preferences.getByRole('tab');
  await preferenceTabs.first().focus();await page.keyboard.press('End');
  assert.equal(await preferences.getByRole('tab',{name:'AYA yerel',exact:true}).evaluate(node=>node===document.activeElement&&node.getAttribute('aria-selected')==='true'),true,'End selects and focuses the final preference category');
  await page.keyboard.press('ArrowRight');
  assert.equal(await preferenceTabs.first().evaluate(node=>node===document.activeElement&&node.getAttribute('aria-selected')==='true'),true,'Arrow navigation wraps to the first category');
  await page.keyboard.press('ArrowLeft');await page.keyboard.press('Home');
  assert.equal(await preferenceTabs.first().evaluate(node=>node===document.activeElement),true,'Home restores the first category');
  assert.equal(await preferences.locator('[role=tab][tabindex="0"]').count(),1,'Only the active category participates in sequential Tab navigation');
  assert.equal(await preferences.getByRole('tabpanel').getAttribute('aria-labelledby'),await preferenceTabs.first().getAttribute('id'));
  await preferences.getByRole('tab', { name: 'Çalışma düzeni', exact: true }).click();
  const reduced = preferences.getByRole('checkbox', { name: /Hareketi azalt/ });
  await reduced.uncheck();
  await reduced.check();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dentaya:workspace-chrome-v1')).reducedMotion), true);
  assert.equal(await page.locator('html').getAttribute('data-workspace-reduced-motion'), 'true');
  const navigation = preferences.locator('.workspace-options input[type="checkbox"]').first();
  await navigation.uncheck();
  await page.keyboard.press('Escape');
  await preferences.waitFor({ state: 'hidden' });
  await page.waitForFunction(()=>document.activeElement?.matches('.desktop-preferences'));
  assert.equal(await launcher.evaluate(node=>node===document.activeElement),true,'Preferences opened by keyboard restore their original focus trigger');
  const rail = await page.locator('.desktop-module-navigation:visible').boundingBox();
  assert.ok(rail && rail.width <= 46, 'Icon-only navigation uses a compact rail');
  assert.ok(await page.locator('.workspace-module-links a').evaluateAll(links => links.length > 0 && links.every(link => link.ariaLabel)), 'Every collapsed icon keeps its name');
  await modules.click();
  await moduleMenu.waitFor({ state: 'visible' });
  assert.equal(await moduleMenu.evaluate(node => node.matches(':modal')), true, 'Collapsing the rail preserves the upper-left folder menu');
  await page.keyboard.press('Escape');
  await moduleMenu.waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+,');
  await preferences.waitFor();
  await navigation.check();
  await page.keyboard.press('Escape');
  await preferences.waitFor({ state: 'hidden' });
  checks.push('Alt+M module menu and search; queued close preserves newer focus; single navigation owner; Ctrl+K search and keyboard focus; modal Escape/focus restoration; Ctrl+, local preferences; folder menu remains available with activity rail hidden');
}

async function mobileActionReachable(page, route) {
  const target = route === '/workspace' ? page.locator('.desktop-content a[href^="/cases/"]').first()
    : route === '/patients' ? page.getByRole('button', { name: '+ Yeni Hasta', exact: true })
      : route === '/appointments' ? page.locator('.apt-head').getByRole('button', { name: '+ Randevu Ekle', exact: true })
        : route === '/finance' ? page.getByRole('button', { name: 'Klinik Fiyatını Kaydet', exact: true })
          : route === '/messages' ? page.locator('.message-composer textarea') : page.locator('#aya-local-message');
  await target.scrollIntoViewIfNeeded();
  assert.equal(await target.isVisible(), true, `${route}: mobile primary control is visible`);
  assert.equal(await target.isEnabled(), true, `${route}: mobile primary control is enabled`);
  const bounds = await target.evaluate(node => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom, width: innerWidth, height: innerHeight }; });
  assert.ok(bounds.left >= -1 && bounds.right <= bounds.width + 1 && bounds.top >= 0 && bounds.bottom <= bounds.height, `${route}: mobile primary control is reachable: ${JSON.stringify(bounds)}`);
}

async function routeActions(page, route) {
  if (route === '/workspace') {
    await page.getByText('DESKTOP-ONLY-001', { exact: false }).first().waitFor();
    assert.ok(await page.locator('.desktop-content a[href^="/cases/"]').count() > 0, 'Workspace exposes a real case record');
  } else if (route === '/patients') {
    const search = page.getByPlaceholder('Ad, referans, telefon veya e-posta ara…');
    await search.fill('Sentetik');
    assert.equal(await page.locator('.patient-card').count(), 1);
    await search.fill('No matching synthetic patient');
    assert.equal(await page.locator('.patient-card').count(), 0, 'Patient search filters actual rows');
    await search.fill('');
    await page.getByRole('button', { name: '+ Yeni Hasta', exact: true }).click();
    await page.getByRole('heading', { name: 'Yeni Hasta', exact: true }).waitFor();
    const dialog = page.getByRole('dialog', { name: 'Yeni Hasta', exact: true });
    await dialog.getByRole('button',{name:'Kapat',exact:true}).click();
    assert.equal(await dialog.count(),0);
    assert.equal(await page.getByRole('button', { name: '+ Yeni Hasta', exact: true }).evaluate(node => node === document.activeElement),true);
  } else if (route === '/appointments') {
    assert.equal(await page.locator('.planner-week>button').count(), 7);
    await page.locator('.apt-head').getByRole('button', { name: '+ Randevu Ekle', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Randevu formu', exact: true });
    await form.waitFor();
    assert.equal(await form.getByRole('combobox', { name: /^Hasta/ }).inputValue(), ids.patient);
    await form.getByRole('button', { name: 'Vazgeç', exact: true }).click();
  } else if (route === '/finance') {
    assert.equal(await page.getByLabel('Hastaya verilen fiyat (EUR)', { exact: true }).inputValue(), '1250.5');
    assert.equal(await page.getByRole('button', { name: 'Klinik Fiyatını Kaydet', exact: true }).isEnabled(), true);
  } else if (route === '/messages') {
    const composer = page.locator('.message-composer textarea');
    await composer.fill('Gönderilmeyen arayüz doğrulama taslağı');
    assert.equal(await page.locator('.message-composer').getByRole('button', { name: 'Gönder', exact: true }).isEnabled(), true);
    const bounds = await page.locator('.message-composer').evaluate(node => { const rect = node.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, height: innerHeight }; });
    assert.ok(bounds.top >= 0 && bounds.bottom <= bounds.height, 'Message draft and Send remain on screen');
    await composer.fill('');
  } else if (route === '/ai') {
    const composer = page.locator('#aya-local-message');
    await composer.fill('1800 × 0,18');
    await page.locator('.aya-chat-composer').getByRole('button', { name: /Gönder/ }).click();
    await page.waitForFunction(() => document.querySelector('#aya-local-message')?.value === '1800 × 0,18' && !document.querySelector('#aya-local-message')?.disabled);
    assert.equal(await page.locator('.aya-message--assistant').count(), 0, 'An unavailable model cannot fabricate a calculation response');
    assert.equal(await page.locator('.aya-message--user').count(), 1, 'The actual question remains visible');
    assert.match(await page.locator('.aya-status').textContent(), /Yerel model bekleniyor/);
    assert.match(await page.locator('.aya-chat-error').textContent(), /model/i);
    assert.equal(await page.locator('.aya-status--model').count(), 0, 'A browser without a model cannot claim ready inference');
    assert.equal(await page.locator('#aya-response-mode').count(), 0, 'A legacy preference cannot restore the removed Core switch');
  }
}

try {
  await fs.mkdir(screenshotDirectory, { recursive: true });
  if (!process.env.DENTAYA_DESKTOP_BASE_URL) {
    server = spawn(process.execPath, browserServerArgs('3064'), { cwd: project, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'desktop-shell-test-placeholder' }, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { logs = (logs + data).slice(-20_000); });
    server.on('exit', code => { serverExit = code; });
  }
  const deadline = Date.now() + 65_000;
  let available = false;
  while (Date.now() < deadline) {
    if (serverExit !== null) throw Error(logs);
    try { if ((await fetch(`${base}/workspace`)).ok) { available = true; break; } } catch { /* Server is still compiling. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(available, `Application server did not become ready at ${base}`);
  browser = await chromium.launch({ headless: true, ...(process.env.DENTAYA_CHROMIUM_PATH ? { executablePath: process.env.DENTAYA_CHROMIUM_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await installFixture(guestContext, false);
  const guest = await guestContext.newPage(); debugPage = guest;
  for(const protectedRoute of ['/workspace','/design','/patients']) {
    await guest.goto(base + protectedRoute);
    await guest.waitForURL('**/login');
    assert.equal(await guest.locator('.cad-professional,.patient-table').count(),0);
  }
  await guest.goto(base + '/demo');
  await guest.locator('.demo-launcher a[href="/local-aya"]').click();
  await guest.waitForURL('**/local-aya');
  await guest.locator('#aya-local-message').waitFor();
  assert.equal(await guest.locator('a[href="/design"]').count(),0,'A local assistant cannot grant access to a CAD workspace');
  const guestWriteCount=interceptedWrites.length;
  await guest.goto(base + '/settings');
  await guest.locator('.guest-local-settings').waitFor();
  assert.equal(new URL(guest.url()).pathname,'/settings','Guest Settings stays on the settings route');
  assert.equal(await guest.getByRole('button',{name:'Tümünü Kaydet',exact:true}).count(),0,'Local settings expose no account or organization submission');
  const guestSettings=guest.locator('.guest-local-settings');
  assert.equal(await guestSettings.getByRole('tab').count(),4);
  await guestSettings.getByRole('combobox',{name:'Renk paletleri',exact:true}).selectOption('theme:navy');
  const originalAppearance=await guest.evaluate(()=>localStorage.getItem('dentaya:customization-v1'));
  assert.equal(JSON.parse(originalAppearance).appearancePreset,'theme:navy');
  await guestSettings.getByRole('tab',{name:'Çalışma düzeni',exact:true}).click();
  await guestSettings.getByRole('checkbox',{name:'Sıkı yerleşim',exact:true}).uncheck();
  assert.equal(await guest.locator('html').getAttribute('data-workspace-compact'),'false','Guest work preferences update the shared shell immediately');
  await guestSettings.getByRole('tab',{name:'AYA yerel',exact:true}).click();
  await guestSettings.getByRole('combobox',{name:'Yanıt biçimi',exact:true}).selectOption('explained');
  await guest.reload();await guest.locator('.guest-local-settings').waitFor();
  await guestSettings.getByRole('tab',{name:'Çalışma düzeni',exact:true}).click();assert.equal(await guestSettings.getByRole('checkbox',{name:'Sıkı yerleşim',exact:true}).isChecked(),false,'Guest local settings persist across reload');
  await guestSettings.getByRole('tab',{name:'AYA yerel',exact:true}).click();assert.equal(await guestSettings.getByRole('combobox',{name:'Yanıt biçimi',exact:true}).inputValue(),'explained','Guest AYA preferences persist across reload');
  await guestSettings.getByRole('tab',{name:'Dil ve bölge',exact:true}).click();await guestSettings.locator('.language-select select').waitFor();
  assert.equal(await guest.evaluate(()=>localStorage.getItem('dentaya:customization-v1')),originalAppearance,'Opening local settings preserves the chosen appearance');
  assert.equal(interceptedWrites.length,guestWriteCount,'Guest appearance, workspace, language and AYA preferences never submit account or organization writes');
  await layout(guest,'/settings-guest',{width:1366,height:768});await layout(guest,'/settings-guest',{width:390,height:844},{mobile:true});
  checks.push('guest cannot access protected records or CAD and can open the local assistant from demo');
  checks.push('guest local Settings stays accessible with persisted workspace/AYA preferences and no account or organization writes');
  await guestContext.close();

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await installFixture(context);
  const page = await context.newPage(); debugPage = page;
  const routes = ['/workspace', '/patients', '/appointments', '/finance', '/messages', '/ai'];
  for (const route of routes) {
    console.log(`Checking desktop shell ${route}`);
    await ready(page, route);
    await layout(page, route, { width: 1366, height: 768 });
    await layout(page, route, { width: 1440, height: 1000 });
    await routeActions(page, route);
    await layout(page, route, { width: 390, height: 844 }, { mobile: true });
    await mobileActionReachable(page, route);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page, '/patients');
  await folderNavigation(page);
  await mobileFolderNavigation(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page, '/patients');
  await keyboardAndPreferences(page);
  await page.reload();
  await page.locator('.patient-card').waitFor();
  assert.equal(await page.locator('[data-loading-reading]').count(),0,'Reload exposes the ready module without a timer');
  assert.equal(await page.locator('html').getAttribute('data-workspace-reduced-motion'), 'true', 'Reduced motion preference persists after reload');
  await context.setOffline(true);
  await page.locator('.desktop-network-status i[data-online="false"]').waitFor();
  assert.match(await page.locator('.desktop-network-status').textContent(), /Çevrimdışı/);
  await context.setOffline(false);
  await page.locator('.desktop-network-status i[data-online="true"]').waitFor();
  checks.push('network status follows real browser online/offline events without a connected-backend claim');

  // Exercise the real settings controls so the shell cannot hard-code a dark
  // background or physical left/right positioning independently of preferences.
  await page.locator('.desktop-titlebar-actions').getByRole('button', { name: 'Görünüm ve tercihler', exact: true }).click();
  const preferences = page.getByRole('dialog', { name: 'Görünüm ve tercihler', exact: true });
  await preferences.waitFor();
  await preferences.getByRole('tab', { name: 'Renk ve görünüm', exact: true }).click();
  const appearance = preferences.locator('.appearance-palette select');
  await appearance.selectOption('theme:light');
  await page.waitForFunction(() => document.documentElement.dataset.dyColorFamily === 'light');
  await page.keyboard.press('Escape');
  await layout(page, '/patients-light', { width: 1440, height: 1000 });
  await page.keyboard.press('Control+,');
  await preferences.waitFor();
  await appearance.selectOption('theme:navy');
  await page.waitForFunction(() => document.documentElement.dataset.dyColorFamily === 'dark');
  await preferences.getByRole('tab', { name: 'Dil ve bölge', exact: true }).click();
  await preferences.locator('.language-select select').selectOption('ar');
  await page.waitForFunction(() => document.documentElement.lang === 'ar' && document.documentElement.dir === 'rtl');
  await page.keyboard.press('Escape');
  await layout(page, '/patients-rtl', { width: 1440, height: 1000 });
  await layout(page, '/patients-rtl', { width: 390, height: 844 }, { mobile: true });
  checks.push('real patient search/create entry, appointment planner/form, finance record controls, bounded message composer, honest unavailable AYA state with preserved question');
  checks.push('persisted reduced motion; light and dark presets; Arabic RTL desktop and mobile');

  const cadContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await installFixture(cadContext, true, { organizationType: 'laboratory', emptyCases: false });
  const exitSave = await cadFolderNavigation(cadContext);
  await cadContext.close();
  await contextualAyaNavigation();
  debugPage = page;

  const submissions = interceptedWrites.filter(write => write !== exitSave && !(
    write.table === 'organization_conversations' && write.method === 'PATCH' && Object.keys(write.payload).every(key => key === 'clinic_last_read_at')
    || write.table === 'user_onboarding' && write.method === 'PATCH' && Number.isInteger(write.payload.current_step) && Object.keys(write.payload).every(key => ['current_step', 'updated_at'].includes(key))
  ));
  assert.deepEqual(submissions, [], 'Visual and navigation verification never submits case, patient, finance or message records');
  assert.deepEqual(errors, [], 'No runtime, hydration or React lifecycle errors');
  const report = { pass: true, release: 'RC65', routes, clinicOwnerDestinations: clinicDestinations.length, cadNavigationRoute: '/design', desktopViewports: ['1366×768', '1440×1000'], mobileViewport: '390×844', checks, samples: layoutSamples.length, screenshots: screenshotDirectory, backend: 'synthetic intercepted HTTP only; no live clinic/backend verification', automaticReadReceiptsIntercepted: interceptedWrites.filter(write => write.table === 'organization_conversations').length, automaticOnboardingSyncIntercepted: interceptedWrites.filter(write => write.table === 'user_onboarding').length, cadGeometryLifecycle: 'separate verify-cad-daily-browser test', pageErrors: 0 };
  await fs.writeFile(path.join(screenshotDirectory, 'desktop-shell-browser-report.json'), JSON.stringify({ ...report, layoutSamples }, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  if (debugPage && !debugPage.isClosed()) {
    await debugPage.screenshot({ path: path.join(screenshotDirectory, 'RC65_Desktop_Shell_Failure.png'), animations: 'disabled', timeout: 15_000 }).catch(() => {});
    console.error(JSON.stringify(await debugPage.evaluate(() => ({ url: location.href, heading: [...document.querySelectorAll('h1')].map(node => node.textContent), width: innerWidth, documentWidth: document.documentElement.scrollWidth, activeElement: document.activeElement?.outerHTML, openDialogs: [...document.querySelectorAll('dialog[open]')].map(node => node.outerHTML.slice(0, 400)), titlebar: document.querySelector('.desktop-titlebar')?.textContent, statusbar: document.querySelector('.desktop-statusbar')?.textContent })).catch(() => null), null, 2));
  }
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  if (server) {
    server.kill('SIGTERM');
    await Promise.race([new Promise(resolve => { if (server.exitCode !== null) resolve(); else server.once('exit', resolve); }), new Promise(resolve => setTimeout(resolve, 3000))]);
  }
}

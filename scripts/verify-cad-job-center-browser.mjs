import { checkRowNavigation } from './support/check-row-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.DENTAYA_DESKTOP_BASE_URL ?? 'http://127.0.0.1:3078';
const colored = process.argv.includes('--ply');
const dense = !colored && process.env.DENTAYA_SMALL_SCAN !== '1';
const scanFile = colored ? 'color-check.ply' : dense ? '608.stl' : 'DentAYA_DemoScan_New.stl';
const scanPath = (dense ? '/training-scans/' : '/demo-scans/') + scanFile;
const faceCount = dense ? (await readFile(path.resolve('public' + scanPath))).readUInt32LE(80) : null;
const evidence = process.env.DENTAYA_SCREENSHOT_DIR;
const runtime = process.env.DENTAYA_PLAYWRIGHT_MODULE;
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright');
const id = value => `d0000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const [userId, labId, clinicId, patientId, newCase, savedCase, badCase, scanId] = Array.from({ length: 8 }, (_, index) => id(index + 1));
const timestamp = '2026-12-09T11:20:00Z';
const user = { id: userId, email: 'cad-job-fixture@example.invalid', role: 'authenticated', aud: 'authenticated', created_at: timestamp, app_metadata: {}, user_metadata: {} };
const records = [
    { id: newCase, case_number: 'LAB-0141', patient_reference: 'HT-08', title: '46 zirkonya kron', tooth_codes: ['46'], material: 'Zirkonya', shade: 'A2', status: 'accepted' },
    { id: savedCase, case_number: 'LAB-0137', patient_reference: 'HT-06', title: '36 anatomik kron', tooth_codes: ['36'], material: 'Seramik', shade: 'A1', status: 'design' },
].map(record => ({ ...record, case_type: 'crown', lab_org_id: labId, clinic_org_id: clinicId, patient_id: patientId, due_date: '2026-12-18', updated_at: timestamp, demo_mode: false }));
const projects = new Map([[savedCase, {
    id: id(65), case_id: savedCase, lab_org_id: labId, source_scan_id: scanId, title: records[1].title, restoration_type: 'crown',
    tooth_codes: ['36'], material: 'Seramik', shade: 'A1', workflow_stage: 'scan', status: 'working', updated_at: timestamp,
    settings: { job_setup: { version: 1, complete: true, active_unit_id: 'unit-36', units: [{ id: 'unit-36', tooth_code: '36', anatomy_code: '36', role: 'single', design_type: 'anatomic_crown', material: 'Seramik', tooth_form: 'natural', morphology_style: 'balanced', attachment_type: 'none', temporary: false, notes: '' }] } },
    margin_points: [], measurements: [],
}]]);
const writes = [], readScopes = [], pageErrors = [];
let failSave = false;

async function seed(context, type) {
    const organization = type === 'laboratory' ? { id: labId, name: 'Örnek Dental Laboratuvar', org_type: type } : { id: clinicId, name: 'Örnek Klinik', org_type: type };
    await context.addInitScript(({ base, user }) => {
        if (location.origin !== base) return;
        // Record actual GPU draw calls, independently of the application's
        // triangle counters. A renderer that silently skips faces must fail.
        const prototype = window.WebGL2RenderingContext.prototype;
        window.__scanDraws = new Set();
        window.__scanPasses = 0;
        for (const method of ['drawElements','drawArrays']) {
            const draw = prototype[method];
            prototype[method] = function(...args) {
                if (args[0] === this.TRIANGLES) {
                    const corners = args[method==='drawElements'?1:2];
                    window.__scanDraws.add(corners);
                    if (corners > 1_000_000) window.__scanPasses++;
                }
                return draw.apply(this, args);
            };
        }
        const exp = Math.floor(Date.now() / 1000) + 7200;
        const token = btoa(JSON.stringify({ sub: user.id, exp, aud: 'authenticated' }));
        localStorage.setItem('sb-127-auth-token', JSON.stringify({ user, access_token: `eyJhbGciOiJIUzI1NiJ9.${token}.fixture`, refresh_token: 'fixture', expires_at: exp, token_type: 'bearer' }));
        localStorage.setItem('dentaya:locale:v1', 'tr');
    }, { base, user });
    await context.route('http://127.0.0.1:54321/**', async route => {
        const request = route.request(), url = new URL(request.url());
        const table = url.pathname.split('/').at(-1), method = request.method();
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-range', 'content-type': 'application/json' };
        let data = [], status = 200;
        if (method === 'OPTIONS') data = {};
        else if (url.pathname.includes('/auth/')) data = { user };
        else if (table === 'memberships') data = [{ id: id(63), organization_id: organization.id, user_id: userId, role: 'owner', status: 'active' }];
        else if (table === 'organizations') data = [organization];
        else if (table === 'profiles') data = [{ id: userId, full_name: 'Örnek Teknisyen' }];
        else if (table === 'cases') {
            readScopes.push({ organization: url.searchParams.get('lab_org_id'), projects: url.searchParams.get('projects.lab_org_id'), due: url.searchParams.get('due_date'), order: url.searchParams.get('order') });
            data = records.map(record => ({ ...record, projects: projects.get(record.id) ?? null }));
            if (url.searchParams.get('projects') === 'is.null') data = data.filter(record => !record.projects);
            if (url.searchParams.get('projects') === 'not.is.null') data = data.filter(record => record.projects);
            if (url.searchParams.get('or')?.includes('0141')) data = data.filter(record => record.id === newCase);
        } else if (table === 'design_projects') {
            if (method === 'POST') {
                const entry = request.postDataJSON();
                writes.push({ method, caseId: entry.case_id });
                projects.set(entry.case_id, { ...entry, id: id(66), updated_at: timestamp });
                data = [projects.get(entry.case_id)];
            } else if (method === 'PATCH') {
                const current = [...projects.values()].find(project => `eq.${project.id}` === url.searchParams.get('id'));
                writes.push({ method, caseId: current?.case_id });
                if (failSave) { status = 503; data = { message: 'Fixture save unavailable' }; }
                else if (current) { Object.assign(current, request.postDataJSON(), { updated_at: new Date().toISOString() }); data = [current]; }
            } else data = [...projects.values()].filter(project => !url.searchParams.has('case_id') || `eq.${project.case_id}` === url.searchParams.get('case_id'));
        } else if (table === 'scan_sessions' && url.searchParams.get('or')?.includes(savedCase)) {
            data = [{ id: scanId, scan_ref: 'LAB-SCAN-05', case_id: savedCase, patient_id: patientId, arch: 'lower', file_name: scanFile, storage_bucket: 'public-demo', storage_path: scanPath, scan_origin: 'laboratory', scan_purpose: 'master_model', captured_at: timestamp }];
        }
        if (Array.isArray(data)) {
            headers['content-range'] = data.length ? `0-${data.length - 1}/${data.length}` : '*/0';
            if (request.headers().accept?.includes('application/vnd.pgrst.object+json')) data = data[0] ?? null;
        }
        await route.fulfill({ status, headers, body: JSON.stringify(data) });
    });
}

async function screenshot(page, name) {
    if (!evidence) return;
    // A 4K software WebGL readback can be slower than the interaction itself.
    // Retrying one capture still runs every geometry and navigation assertion.
    if (process.env.DENTAYA_CAPTURE_NAME && process.env.DENTAYA_CAPTURE_NAME !== name) return;
    await page.screenshot({ timeout:name.endsWith('-3840') ? 300000 : 120000, path: path.join(evidence, name + '.png'), animations: 'disabled', style: 'nextjs-portal { display: none !important; }' });
}

if (evidence) await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({
    ...(process.env.DENTAYA_CHROMIUM_PATH ? { executablePath: process.env.DENTAYA_CHROMIUM_PATH } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
async function run() {
    const lab = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await seed(lab, 'laboratory');
    if (colored) await lab.route(base + scanPath, route => route.fulfill({
        contentType:'application/octet-stream', body:[
            'ply','format ascii 1.0','element vertex 5','property float x','property float y','property float z',
            'property uchar red','property uchar green','property uchar blue','element face 6',
            'property list uchar int vertex_indices','end_header',
            '-14 -14 0 160 40 30','14 -14 0 180 120 60','14 14 0 55 160 70','-14 14 0 40 75 160','0 0 12 230 190 130',
            '3 0 1 4','3 1 2 4','3 2 3 4','3 3 0 4','3 0 2 1','3 0 3 2','',
        ].join('\n'),
    }));
    const page = await lab.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(base + '/design', { timeout: 120000 });
    const center = page.locator('.cad-job-center');
    await center.getByRole('button', { name: 'LAB-0141', exact: true }).waitFor();
    assert.equal(await page.locator('.desktop-titlebar').count(), 1);
    assert.equal(await page.locator('.cad-professional').count(), 0);
    assert.equal(writes.length, 0, 'Opening CAD lists work without creating a project');
    await page.keyboard.press('Control+f');
    assert.equal(await center.getByRole('searchbox').evaluate(el=>document.activeElement===el), true);
  await checkRowNavigation(center);
    const first = center.getByRole('button',{name:'LAB-0141',exact:true});
    await first.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await center.getByRole('button',{name:'LAB-0137',exact:true}).getAttribute('aria-pressed'),'true');
    await page.keyboard.press('Home');
    assert.equal(await first.getAttribute('aria-pressed'),'true');
    await center.getByText('36 anatomik kron',{exact:true}).first().click();
    assert.equal(await center.getByRole('link', { name: 'Tasarımı aç' }).getAttribute('href'), '/design?case=' + savedCase);
    await screenshot(page, 'DentAYA-CAD-Is-Merkezi-1920');
    const overdue = center.getByRole('button',{ name:'Geciken',exact:true });
    const overdueLoad = page.waitForRequest(req=>new URL(req.url()).searchParams.get('due_date')?.startsWith('lt.'));
    await overdue.click();
    await overdueLoad;
    assert.equal(await overdue.getAttribute('aria-pressed'),'true');
    await overdue.click();
    const sortLoad = page.waitForRequest(req=>new URL(req.url()).searchParams.get('order')?.startsWith('due_date.asc'));
    await center.getByRole('button',{name:'Termin'}).click();
    await sortLoad;
    assert.ok(readScopes.some(entry=>entry.due && entry.due.startsWith('lt.')));
    await center.getByRole('button', { name: 'Yeni tasarım', exact: true }).click();
    await center.getByRole('button', { name: 'LAB-0141', exact: true }).waitFor();
    assert.equal(await center.getByRole('button', { name: 'LAB-0137', exact: true }).count(), 0);
    await center.getByRole('searchbox').fill('0141');
    await center.getByRole('link', { name: 'Tasarıma başla' }).click();
    await page.waitForURL('**/design?case=' + newCase);
    await page.locator('.cad-professional').waitFor();
    assert.equal(await page.locator('.desktop-titlebar').count(), 0);
    const setup = page.getByRole('dialog', { name: 'CAD iş tanımı' });
    await setup.getByRole('button', { name: 'Kapat', exact: true }).click();
    assert.deepEqual(writes.filter(write => write.method === 'POST'), [{ method: 'POST', caseId: newCase }]);
    failSave = true;
    const exit = page.locator('.cad-main-header').getByRole('button', { name: 'Kaydet ve çık', exact: true });
    await exit.click();
    const saveFailure = page.getByRole('dialog', { name: 'CAD projesi kaydedilemedi.' });
    await saveFailure.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('case'), newCase);
    failSave = false;
    await saveFailure.getByRole('button', { name: 'Kaydet ve çık', exact: true }).click();
    await page.waitForURL('**/design');
    await center.getByRole('button', { name: 'Kayıtlı tasarımlar' }).click();
    await center.getByRole('button', { name: 'LAB-0137', exact: true }).click();
    await center.getByRole('link', { name: 'Tasarımı aç' }).click();
    await page.waitForFunction(() => document.querySelector('[data-cad-render-state]')?.getAttribute('data-cad-render-state') &&
        JSON.parse(document.querySelector('[data-cad-render-state]').getAttribute('data-cad-render-state')).lower?.visible, undefined, { timeout: 60000 });
    const workbench = page.locator('.cad-professional');
    const status = page.locator('[data-source-faces]');
    await status.waitFor({state:'attached',timeout:75000});
    if (dense) {
        for (const key of ['source','render','analysis']) {
            assert.equal(Number(await status.getAttribute('data-'+key+'-faces')),faceCount);
        }
        await page.waitForFunction(count=>window.__scanDraws.has(count*3),faceCount,{timeout:75000});
    }
    if (colored) {
        const palette=page.locator('.cad-render-palette select');
        const expectColors = async enabled => {
            await page.waitForFunction(enabled => {
                const render=JSON.parse(document.querySelector('[data-cad-render-state]').dataset.cadRenderState);
                return render.lower?.visible && render.lower?.vertexColors === enabled;
            }, enabled,{timeout:12000});
        };
        await expectColors(false);
        await palette.selectOption('natural');
        await expectColors(true);
        await page.locator('[data-cad-menu=app]>summary').click();
        await page.getByRole('button',{name:'Uzman',exact:true}).click();
        await page.getByRole('tab',{name:'İç yüzey',exact:true}).click();
        const axis=page.locator('.cad-inspector-section').filter({has:page.locator('summary',{hasText:/Giriş ekseni/i})});
        const toggle=axis.locator('summary');
        if (await axis.getAttribute('open') === null) await toggle.click();
        await axis.getByRole('button',{name:'Undercut haritası',exact:true}).click();
        await page.locator('.cad-analysis-key').waitFor();
        await expectColors(true);
        await axis.getByRole('button',{name:'Doğal görünüm',exact:true}).click();
        await page.locator('.cad-analysis-key').waitFor({state:'detached'});
        await expectColors(true);
        await screenshot(page,'DentAYA-PLY-restore-1920');
        await palette.selectOption('technical');
        await expectColors(false);
        await palette.selectOption('natural');
        await expectColors(true);
        assert.deepEqual(pageErrors,[]);
        console.log('PASS: PLY vertex colors, undercut, technical / natural palette and restore');
        return;
    }
    const cameraButtons = page.locator('.cad-camera-direct button');
    assert.equal(await cameraButtons.count(),6);
    for (const [width,height] of [[1920,1080],[2560,1440],[3840,2160]]) {
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const area = await page.locator('[data-cad-render-state] canvas').first().boundingBox();
        assert.ok(area && area.width>width*.55 && area.height>height*.55);
        assert.ok(await workbench.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await screenshot(page, 'DentAYA-CAD-'+(dense?'608':'Tasarim')+'-'+width);
    }
    if (dense) {
        // Observe the idle workbench for longer than the legacy one-second
        // redraw interval. A real camera interaction must still submit a draw.
        const idle = await page.evaluate(async () => {
            const before = window.__scanPasses;
            await new Promise(resolve=>setTimeout(resolve,1550));
            return {before, after:window.__scanPasses};
        });
        assert.ok(idle.before > 0);
        assert.equal(idle.after, idle.before, 'The idle workbench must not continually redraw a dense scan');
        const surface = await page.locator('[data-cad-render-state] canvas').first().boundingBox();
        await page.mouse.move(surface.x + surface.width / 2, surface.y + surface.height / 2, {steps: 6});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.equal(await page.evaluate(()=>window.__scanPasses),idle.after,'Passive orbit hover must not draw a dense scan');
        await cameraButtons.first().click();
        await page.waitForFunction(value=>window.__scanPasses>value,idle.after);
        console.log('PASS: zero idle dense draws over 1550 ms and passive hover, camera control resumed rendering.');
    }
    await page.keyboard.press('F8');
    await page.waitForSelector('main[data-focus-view="true"]');
    assert.equal(await page.locator('.cad-object-panel').count(),0);
    await screenshot(page,'DentAYA-CAD-Odak-3840');
    await page.keyboard.press('F8');
    await page.waitForSelector('main[data-focus-view="false"]');
    await page.setViewportSize({width:1920,height:1080});
    if (dense) console.log('PASS: each surface path and WebGL TRIANGLES draw contain '+faceCount+' faces.');
    assert.ok(readScopes.filter(scope => scope.projects).every(scope => scope.organization === `eq.${labId}` && scope.projects === `eq.${labId}`));
    await page.goto(base + '/design?case=' + badCase);
    await page.getByText('Bu vaka bulunamadı.', { exact: true }).waitFor();
    assert.equal(writes.filter(write => write.method === 'POST').length, 1);
    for (const query of ['?case=broken', `?case=${newCase}&case=${savedCase}`]) {
        await page.goto(base + '/design' + query);
        await center.waitFor();
        assert.equal(await page.locator('.cad-professional').count(), 0);
    }
    const savedRow = center.getByRole('row', { name: /LAB-0137/ });
    await savedRow.getByText('Çalışılıyor', { exact: true }).waitFor();
    projects.get(savedCase).status = 'approved';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await savedRow.getByText('Onaylandı', { exact: true }).waitFor();
    const clinic = await browser.newContext();
    await seed(clinic, 'clinic');
    const denied = await clinic.newPage();
    await denied.goto(base + '/design?case=' + savedCase);
    await denied.locator('.dy-workspace-access [role=alert]').waitFor();
    assert.equal(await denied.locator('.cad-professional').count(), 0);
    assert.deepEqual(pageErrors, []);
    console.log('PASS: scoped case register, saved/new modes, explicit project creation, missed-save guard, return to work list, loaded WebGL model at 1080p/1440p/4K, F8, sort/filter and keyboard selection, invalid case and clinic access. Backend intercepted.');
}
try { await run(); } finally {
    await browser.close();
}

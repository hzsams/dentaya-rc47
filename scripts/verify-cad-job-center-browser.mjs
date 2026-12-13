import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.DENTAYA_DESKTOP_BASE_URL ?? 'http://127.0.0.1:3078';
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
            readScopes.push({ organization: url.searchParams.get('lab_org_id'), projects: url.searchParams.get('projects.lab_org_id') });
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
            data = [{ id: scanId, scan_ref: 'LAB-SCAN-05', case_id: savedCase, patient_id: patientId, arch: 'lower', file_name: 'DentAYA_DemoScan_New.stl', storage_bucket: 'public-demo', storage_path: '/demo-scans/DentAYA_DemoScan_New.stl', scan_origin: 'laboratory', scan_purpose: 'master_model', captured_at: timestamp }];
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
    await page.screenshot({ path: path.join(evidence, name + '.png'), animations: 'disabled', style: 'nextjs-portal { display: none !important; }' });
}

if (evidence) await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({
    ...(process.env.DENTAYA_CHROMIUM_PATH ? { executablePath: process.env.DENTAYA_CHROMIUM_PATH } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
    const lab = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await seed(lab, 'laboratory');
    const page = await lab.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(base + '/design', { timeout: 120000 });
    const center = page.locator('.cad-job-center');
    await center.getByRole('button', { name: 'LAB-0141', exact: true }).waitFor();
    assert.equal(await page.locator('.desktop-titlebar').count(), 1);
    assert.equal(await page.locator('.cad-professional').count(), 0);
    assert.equal(writes.length, 0, 'Opening CAD lists work without creating a project');
    await center.getByRole('button', { name: 'LAB-0137', exact: true }).click();
    assert.equal(await center.getByRole('link', { name: 'Tasarımı aç' }).getAttribute('href'), '/design?case=' + savedCase);
    await screenshot(page, 'DentAYA-CAD-Is-Merkezi-1920');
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
    await screenshot(page, 'DentAYA-CAD-Tasarim-1920');
    await page.setViewportSize({ width: 3840, height: 2160 });
    await screenshot(page, 'DentAYA-CAD-Tasarim-3840');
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
    console.log('PASS: scoped case register, saved/new modes, explicit project creation, missed-save guard, return to work list, loaded WebGL model at 1080p/4K, invalid case and clinic access. Backend intercepted.');
} finally {
    await browser.close();
}

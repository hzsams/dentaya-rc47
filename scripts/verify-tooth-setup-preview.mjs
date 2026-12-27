import { browserServerArgs } from './support/browser-server.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ALL_TEETH } from '../src/lib/tooth-plan.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'http://127.0.0.1:3079/tooth-setup-preview';
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;
const output = process.env.DENTAYA_SCREENSHOT_DIR;
let server;
let browser;
let logs = '';

try {
    server = spawn(process.execPath, browserServerArgs('3079'), {
        cwd:root, env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}, stdio:['ignore','pipe','pipe'],
    });
    for (const stream of [server.stdout,server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-20000); });
    let ready = false;
    const deadline = Date.now() + 65000;
    while (Date.now() < deadline && server.exitCode === null) {
        try { if ((await fetch(url,{signal:AbortSignal.timeout(4000)})).ok) { ready = true; break; } } catch {}
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.ok(ready, 'Preview server did not start');
    browser = await chromium.launch({
        headless:true, ...(process.env.DENTAYA_CHROMIUM_PATH ? {executablePath:process.env.DENTAYA_CHROMIUM_PATH} : {}),
        args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({viewport:{width:1600,height:1000},reducedMotion:'reduce',deviceScaleFactor:1.25});
    const errors = [], imports = new Set(), writes = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        const pathname = new URL(response.url()).pathname;
        if (response.ok() && /^\/tooth-anatomy\/\d+\.bin$/.test(pathname)) imports.add(pathname);
    });
    page.on('request', request => {
        if (request.method() !== 'GET' && request.url().includes('/rest/v1/')) writes.push(request.url());
    });
    await page.addInitScript(() => {
        localStorage.setItem('dentaya:locale:v1','tr');
        localStorage.setItem('dentaya:experience:v1',JSON.stringify({motion:'reduced'}));
        document.addEventListener('DOMContentLoaded',()=>{
            const style=document.createElement('style');style.textContent='nextjs-portal{visibility:hidden!important}';document.head.appendChild(style);
        });
    });
    await page.goto(url);
    await page.locator('.anatomy-number[data-tooth="48"]').waitFor({timeout:35000});
    assert.equal(imports.size,28,'28 individually licensed atlas geometries and four marked display variants');
    assert.deepEqual(await page.locator('.anatomy-number').evaluateAll(nodes => nodes.map(node => node.dataset.tooth)),ALL_TEETH);
    assert.equal(await page.locator('.desktop-shell').count(),0);
    assert.equal(await page.locator('.anatomy-source').getAttribute('href'),'/tooth-anatomy/ATTRIBUTION.txt');
    assert.match(await page.locator('.anatomy-source').textContent(),/temsili/);
    const canvas = await page.locator('.anatomy-stage canvas').evaluate(node => {
        const gl = node.getContext('webgl2');
        return {ok:Boolean(gl && !gl.isContextLost()),width:gl?.drawingBufferWidth ?? 0, cssWidth:node.clientWidth};
    });
    assert.ok(canvas.ok && canvas.width > canvas.cssWidth,'High-DPI WebGL drawing buffer is active');

    const number = code => page.locator(`button.anatomy-number[data-tooth="${code}"]`);
    for (const code of ['47','48','37','38']) {
        await number(code).press('Space');
        assert.equal(await number(code).getAttribute('aria-pressed'),'true');
    }
    await number('47').press('Space');
    assert.equal(await number('47').getAttribute('aria-pressed'),'false');
    assert.equal(await number('48').getAttribute('aria-pressed'),'true');
    const connector = page.getByRole('button',{name:/37–38: Köprü kur/});
    await connector.focus();
    await connector.press('Space');
    assert.equal(await page.locator('.anatomy-bridge-band.is-linked').count(),1);
    assert.equal(await page.locator('.anatomy-number.is-bridge').count(),2);
    const options = page.getByRole('group',{name:'Restorasyon türü'});
    assert.equal(await options.getByRole('button').count(),15);
    await options.getByRole('button',{name:'Köprü',exact:true}).click();
    assert.equal(await page.getByLabel('Siman boşluğu mm',{exact:true}).count(),0);
    await page.getByLabel('Bağlantı alanı mm²',{exact:true}).fill('9');
    await options.getByRole('button',{name:'Anatomik kron',exact:true}).click();
    assert.ok(await page.getByLabel('Siman boşluğu mm',{exact:true}).isVisible());
    assert.equal(await page.getByLabel('Bağlantı alanı mm²',{exact:true}).count(),0);
    await options.getByRole('button',{name:'Köprü',exact:true}).click();
    assert.equal(await page.getByLabel('Bağlantı alanı mm²',{exact:true}).inputValue(),'9');
    await page.getByRole('button',{name:'Sağ oblik',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Sağ oblik',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await number('38').getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Üstten',exact:true}).click();
    if (output) { await fs.mkdir(output,{recursive:true}); await page.screenshot({path:path.join(output,'DentAYA-RC64-Dis-Tanimi.png'),animations:'disabled'}); }
    await page.setViewportSize({width:420,height:860});
    assert.ok(await page.locator('.tooth-preview-small-dentition').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.reload();
    await page.getByRole('button',{name:'Seçimi temizle',exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Seçimi temizle',exact:true}).isDisabled());
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({pass:true,atlasMeshes:imports.size,independentFdi:ALL_TEETH.length,restorationOptions:15,webgl:true,highDpi:1.25,bridgeBands:true,workspaceWrites:0},null,2));
} catch (error) {
    console.error(logs);
    if (output && browser) {
        await fs.mkdir(output,{recursive:true});
        await browser.contexts()[0]?.pages()[0]?.screenshot({path:path.join(output,'tooth-setup-preview-failure.png'),timeout:5000}).catch(()=>{});
    }
    throw error;
} finally {
    await browser?.close();
    server?.kill('SIGTERM');
}

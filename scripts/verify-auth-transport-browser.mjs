import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default ?? playwright;

const listen = async server => {
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
  return server.address().port;
};
const close = server => new Promise(done => server.close(done));
const portProbe = createServer();
const port = await listen(portProbe);
await close(portProbe);
const origin = `http://127.0.0.1:${port}`;
const password = 'Synthetic-Password-42';
let next, browser, log = '', exitCode;
let cors = true;
let preflights = 0;
const writes = [];

const provider = createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    preflights++;
    response.writeHead(204, cors ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'apikey,authorization,content-type,x-client-info,x-supabase-api-version',
      'Access-Control-Max-Age': '0',
    } : {});
    response.end();
    return;
  }
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('X-Supabase-Api-Version', '2024-01-01');
  response.setHeader('Access-Control-Expose-Headers', 'X-Supabase-Api-Version');
  if (request.method !== 'POST' || !request.url.startsWith('/auth/v1/signup')) {
    response.writeHead(404).end('{}');
    return;
  }

  let raw = '';
  for await (const chunk of request) raw += chunk;
  const { email, data } = JSON.parse(raw);
  writes.push({email, name:data.full_name});
  const fixture = {
    'database@fixture.invalid': [500, {message:'Database error saving new user'}],
    'mail@fixture.invalid': [500, {message:'Error sending confirmation email'}],
    'service@fixture.invalid': [503, {message:'Unavailable'}],
    'closed@fixture.invalid': [422, {code:'signup_disabled', message:'Signups not allowed'}],
  }[email];
  const [status, body] = fixture ?? [200, {id:'00000000-0000-4000-8000-000000000099', email, aud:'authenticated'}];
  response.writeHead(status).end(JSON.stringify(body));
});

try {
  const backend = `http://127.0.0.1:${await listen(provider)}`;
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEXT_PUBLIC_SUPABASE_')));
  next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd:root, env:{...cleanEnv, NEXT_TELEMETRY_DISABLED:'1', NEXT_PUBLIC_SUPABASE_URL:backend,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-account-transport'},
    stdio:['ignore','pipe','pipe'],
  });
  for (const stream of [next.stdout,next.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-16000); });
  next.once('exit', code => { exitCode = code ?? 1; });
  const limit = Date.now() + 65000;
  let ready = false;
  while (Date.now() < limit && exitCode === undefined) {
    try {
      if ((await fetch(origin + '/register', {signal:AbortSignal.timeout(6000)})).ok) { ready = true; break; }
    } catch { /* Wait for the account page to compile. */ }
    await new Promise(done => setTimeout(done, 250));
  }
  assert.ok(ready, 'The registration page must compile');

  browser = await chromium.launch({headless:true, ...(process.env.DENTAYA_CHROMIUM_PATH
    ? {executablePath:process.env.DENTAYA_CHROMIUM_PATH} : {}), args:['--no-sandbox','--disable-dev-shm-usage']});
  async function workPage() {
    const page = await browser.newPage();
    await page.goto(origin + '/register');
    await page.locator('[data-account-connection="configured"]').waitFor();
    return page;
  }
  async function populate(page, email, name = 'Test User') {
    await page.getByLabel('Ad soyad',{exact:true}).fill(name);
    await page.getByLabel('E-posta',{exact:true}).fill(email);
    await page.getByLabel('Şifre',{exact:true}).fill(password);
    await page.getByLabel('Şifreyi doğrula',{exact:true}).fill(password);
  }
  const submit = page => page.getByRole('button',{name:'Hesap oluştur',exact:true}).click();

  const page = await workPage();
  await populate(page, 'database@fixture.invalid', '😀');
  await submit(page);
  await page.getByRole('alert').filter({hasText:'Ad ve soyad alanına en az iki karakter gir.'}).waitFor();
  assert.equal(writes.length,0,'One Unicode character must not reach the profile trigger');

  for (const [email, error] of [
    ['database@fixture.invalid','Hesap sunucusu yeni hesabı kaydedemedi.'],
    ['mail@fixture.invalid','Hesap sunucusu doğrulama e-postasını gönderemedi.'],
    ['service@fixture.invalid','Hesap sunucusu hata döndürdü. Hesabın durumu doğrulanamadı.'],
    ['closed@fixture.invalid','Hesap sunucusunda yeni kayıtlar kapalı.'],
  ]) {
    await populate(page,email);
    await submit(page);
    await page.getByRole('alert').filter({hasText:error}).waitFor();
  }
  assert.equal(writes.length,4);
  assert.ok(preflights>0,'The real cross-origin browser must perform CORS preflight');
  await page.close();

  cors = false;
  const blockedPage = await workPage();
  await populate(blockedPage,'blocked@fixture.invalid');
  await submit(blockedPage);
  await blockedPage.getByRole('alert').filter({hasText:'DentAYA hesap sunucusundan yanıt alamadı.'}).waitFor();
  assert.equal(writes.length,4,'Blocked preflight must not create a POST request');
  await blockedPage.close();

  cors = true;
  const successPage = await workPage();
  await populate(successPage,'success@fixture.invalid');
  await submit(successPage);
  await successPage.getByRole('status').filter({hasText:'Hesabını doğrulamak için gelen kutunu kontrol et.'}).waitFor();
  assert.equal(writes.length,5);
  console.log('PASS: real Chromium cross-origin preflight, transport rejection, Auth 500/503 errors, disabled registration, Unicode name guard and signup success. Local fixture only.');
} catch (error) {
  console.error(error, log);
  process.exitCode = 1;
} finally {
  await browser?.close();
  next?.kill();
  await close(provider);
}

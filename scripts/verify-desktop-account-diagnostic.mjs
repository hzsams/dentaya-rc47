import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeDesktopAccountDiagnostic } from './support/build-desktop-account-diagnostic.mjs';

const root = await mkdtemp(join(tmpdir(), "dentaya probe's test "));
const publicKey = 'sb_publishable_fixture-only-key-1234';
const privateKey = 'sb_secret_fixture-never-send-this';
const origin = 'http://127.0.0.1:3210';
const requests = [];
let allow = 'apikey, authorization, content-type, x-client-info, x-supabase-api-version';
let signupDisabled = false;
const server = createServer((request, response) => {
  requests.push({ method: request.method, path: request.url, headers: request.headers });
  if (request.url === '/auth/v1/health') {
    response.writeHead(401).end('Read-only fixture');
  } else if (request.url === '/auth/v1/signup' && request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': allow,
    }).end();
  } else if (request.url === '/auth/v1/settings' && request.method === 'GET') {
    response.writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ disable_signup: signupDisabled, external: { email: true } }));
  } else {
    response.writeHead(404).end();
  }
});

const write = async (relative, contents) => {
  const file = join(root, relative);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, contents);
};
const launcher = join(root, 'DentAYA-Hesap-Tani.cmd');
const script = fileURLToPath(new URL('./support/diagnose-desktop-account.ps1', import.meta.url));

function run() {
  const windows = process.platform === 'win32';
  const binary = windows ? process.env.ComSpec : process.env.DENTAYA_PWSH_BIN ?? 'pwsh';
  const args = windows ? ['/d', '/s', '/c', `""${launcher}" --no-pause"`] : ['-NoProfile', '-NonInteractive', '-File', script];
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, args, {
      cwd:root, shell:false, windowsVerbatimArguments:windows, env:{...process.env, LOCALAPPDATA:root},
      stdio:['ignore','pipe','pipe'], timeout:35000,
    });
    let combined = '';
    proc.stdout.on('data', chunk => { combined += chunk; });
    proc.stderr.on('data', chunk => { combined += chunk; });
    proc.once('error', reject);
    proc.once('close', code => {
      if (code === 0) resolve(combined);
      else reject(new Error(`Probe exited with code ${code}. Output is withheld.`));
    });
  });
}

try {
  await new Promise((ready, fail) => server.once('error', fail).listen(0,'127.0.0.1',ready));
  const base = `http://127.0.0.1:${server.address().port}`;
  const bundle = 'Programs/DentAYA/resources/app-next/.next/static/chunks/account.js';
  writeDesktopAccountDiagnostic(launcher);
  await write('DentAYA/Builds/rc64-current/dist-desktop/latest-build.json', '{}');
  await write('DentAYA/Builds/rc64-current/.env.local',
    `NEXT_PUBLIC_SUPABASE_URL="${base}"\r\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${publicKey}\r\nSERVER_ONLY_SECRET=${privateKey}\r\n`);
  await write('DentAYA/Builds/rc64-incomplete/.env.local', 'NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:1');
  await write(bundle, `let x={url:"${base}",publishableKey:"${publicKey}",anonKey:void 0};`);

  const local = await run();
  assert.match(local, /kaynak=kurulu_uygulama.*erisim=HTTP_401.*on_kontrol=GECTI.*ayarlar=KAYIT_ACIK/);
  assert.ok(!local.includes(publicKey) && !local.includes(privateKey));
  assert.equal(requests[1].headers.origin,origin);
  assert.equal(requests[1].headers['access-control-request-method'],'POST');
  assert.ok(requests[1].headers['access-control-request-headers'].includes('authorization'));
  assert.equal(requests[2].headers.apikey,publicKey);
  assert.deepEqual(requests.map(req => [req.method,req.path]), [
    ['GET','/auth/v1/health'], ['OPTIONS','/auth/v1/signup'], ['GET','/auth/v1/settings'],
  ]);

  requests.length = 0;
  allow = '*';
  signupDisabled = true;
  await rm(join(root,bundle));
  const fallback = await run();
  assert.match(fallback, /kaynak=son_tamamlanan_derleme.*on_kontrol=AUTHORIZATION_IZNI_YOK.*ayarlar=KAYIT_KAPALI/);
  assert.ok(!fallback.includes(publicKey) && !fallback.includes(privateKey));
  assert.equal(requests.length,3);

  requests.length = 0;
  await write(bundle, `let x={url:"${base}",publishableKey:"${privateKey}",anonKey:void 0};`);
  const rejected = await run();
  assert.match(rejected,/kaynak=kurulu_uygulama.*ayarlar=ACIK_ANAHTAR_BULUNAMADI/);
  assert.deepEqual(requests.map(req=>req.method),['GET','OPTIONS']);
  assert.ok(!requests.some(req=>req.headers.apikey || req.headers.authorization));
  assert.ok(!rejected.includes(privateKey));
  console.log(`PASS: ${process.platform} diagnostic, installed and completed-build discovery, read-only requests, signup setting labels, real CORS response parsing and key redaction.`);
} finally {
  await new Promise(done => server.close(done));
  await rm(root,{recursive:true,force:true});
}

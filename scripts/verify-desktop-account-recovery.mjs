import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {readDesktopAccountConnection} from '../electron/account-connection.cjs';


const publishable = 'sb_publishable_fixture_public_key';
const jwt = role => `e30.${Buffer.from(JSON.stringify({role})).toString('base64url')}.signature`;

function writeBuild(root, label, {date, url = 'https://stage.example.com', key = publishable, kind = 'PUBLISHABLE', complete = true, invalidReceipt = false, release = 65, receiptRelease = release}) {
  const version = `1.0.0-rc.${receiptRelease}`;
  const build = path.join(root, 'DentAYA', 'Builds', `rc${release}-${label}`);
  const dist = path.join(build, 'dist-desktop');
  const env = `NEXT_PUBLIC_SUPABASE_URL="${url}"\r\nNEXT_PUBLIC_SUPABASE_${kind}_KEY=${key}\r\nSUPABASE_SERVICE_ROLE_KEY=${jwt('service_role')}\r\nGOOGLE_MAPS_ROUTES_KEY=server-only-fixture\r\n`;
  mkdirSync(dist, {recursive:true});
  writeFileSync(path.join(build, '.env.local'), env);
  if (complete) {
    const output = invalidReceipt ? path.join(root, 'foreign') : path.join(dist, 'package-fixture', 'attempt-1');
    const receipt = path.join(dist, 'latest-build.json');
    writeFileSync(receipt, JSON.stringify({version,buildId:'fixture',output,installer:path.join(output,`DentAYA-Setup-${version}.exe`)}));
    utimesSync(receipt, date, date);
  }
  return {build,env};
}

test('recovers only the public pair from the newest valid completed Windows build', t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'dentaya-account-recovery-'));
  t.after(() => rmSync(directory,{recursive:true,force:true}));
  assert.equal(readDesktopAccountConnection({localAppData:directory}), null);
  writeBuild(directory,'first',{date:1});
  const expected = writeBuild(directory,'legacy',{date:2,release:64,url:'http://127.0.0.1:54321',key:jwt('anon'),kind:'ANON'});
  writeBuild(directory,'last-incomplete',{date:3,complete:false});
  writeBuild(directory,'last-invalid-receipt',{date:4,invalidReceipt:true});
  writeBuild(directory,'unsafe-key',{date:5,key:jwt('service_role'),kind:'ANON'});
  writeBuild(directory,'unsafe-url',{date:6,url:'http://stage.example.com'});
  writeBuild(directory,'desktop-loopback',{date:7,url:'http://127.0.0.1:3210'});
  assert.deepEqual(readDesktopAccountConnection({localAppData:directory}), {
    url:'http://127.0.0.1:54321',key:jwt('anon'),kind:'anon',
  });
  writeBuild(directory,'wrong-receipt',{date:10,release:65,receiptRelease:64});
  writeBuild(directory,'unsupported',{date:11,release:67});
  assert.equal(readFileSync(path.join(expected.build,'.env.local'),'utf8'), expected.env);
  writeBuild(directory,'newest-valid',{date:8,url:'https://new.example.com/'});
  assert.deepEqual(readDesktopAccountConnection({localAppData:directory}), {
    url:'https://new.example.com',key:publishable,kind:'publishable',
  });
  writeBuild(directory,'current',{date:9,release:66,url:'https://current.example.com/'});
  writeBuild(directory,'mismatched-current',{date:12,release:66,receiptRelease:65});
  writeBuild(directory,'current-incomplete',{date:13,release:66,complete:false});
  assert.deepEqual(readDesktopAccountConnection({localAppData:directory}), {
    url:'https://current.example.com',key:publishable,kind:'publishable',
  });
});

test('an install with its own configured account project takes precedence', () => {
  const baked = 'https://baked.example.com';
  const program = `
    import assert from 'node:assert/strict';
    import {desktopAccountBootstrapJson, getPublicConnection} from './src/lib/public-connection.ts';
    assert.equal(getPublicConnection().clientUrl, process.env.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(getPublicConnection().clientKey, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    assert.equal(desktopAccountBootstrapJson(), null);
  `;
  const result = spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',program],{
    env:{...process.env,
      NEXT_PUBLIC_SUPABASE_URL:baked,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publishable,
      DENTAYA_RUNTIME_SUPABASE_URL:'https://recovered.example.com',DENTAYA_RUNTIME_SUPABASE_PUBLISHABLE_KEY:publishable,
    },
    timeout:10000,
    encoding:'utf8',
  });
  assert.equal(result.status,0,result.stderr);
});

test('browser bootstrap, health and workspace authority use the same recovered Auth project', async t => {
  const publicNames = Object.keys(process.env).filter(name => /^(NEXT_PUBLIC|DENTAYA_RUNTIME)_SUPABASE_/.test(name));
  const snapshot = Object.fromEntries(publicNames.map(name => [name,process.env[name]]));
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  for (const name of publicNames) delete process.env[name];
  t.after(() => {
    for (const name of Object.keys(process.env).filter(key=>/^(NEXT_PUBLIC|DENTAYA_RUNTIME)_SUPABASE_/.test(key))) delete process.env[name];
    Object.assign(process.env,snapshot);
    if (serviceRole === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRole;
  });

  const { desktopAccountBootstrapId, desktopAccountBootstrapJson, getPublicConnection } = await import('../src/lib/public-connection.ts');
  const { GET: readHealth } = await import('../src/app/api/health/route.ts');
  const { POST: checkAuthority } = await import('../src/app/api/workspace/authority/route.ts');
  const account = '00000000-0000-4000-8000-000000000001';
  const organization = '00000000-0000-4000-8000-000000000002';
  const token = 'Bearer fixture-account-session-token';
  const requests = [];
  const server = http.createServer((request,response)=>{
    const url = new URL(request.url,'http://127.0.0.1');
    requests.push({path:url.pathname,key:request.headers.apikey,authorization:request.headers.authorization});
    const data = {
      '/auth/v1/user':{id:account},
      '/rest/v1/memberships':[{role:'owner'}],
      '/rest/v1/organizations':[{org_type:'academic'}],
    }[url.pathname];
    response.writeHead(data ? 200 : 404,{'Content-Type':'application/json'});
    response.end(JSON.stringify(data ?? {}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));

  assert.equal(desktopAccountBootstrapJson(), null);
  assert.equal((await readHealth(new Request('http://127.0.0.1/api/health'))).status,503);
  const runtimeUrl = `http://127.0.0.1:${server.address().port}`;
  process.env.DENTAYA_RUNTIME_SUPABASE_URL = runtimeUrl;
  process.env.DENTAYA_RUNTIME_SUPABASE_PUBLISHABLE_KEY = publishable;
  process.env.SUPABASE_SERVICE_ROLE_KEY = jwt('service_role');

  const json = desktopAccountBootstrapJson();
  assert.deepEqual(JSON.parse(json),{url:runtimeUrl,key:publishable,kind:'publishable'});
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis,'document');
  try {
    Object.defineProperty(globalThis,'document',{configurable:true,value:{
      getElementById: id => id === desktopAccountBootstrapId ? {textContent:json} : null,
    }});
    assert.equal(getPublicConnection().clientUrl,runtimeUrl);
    assert.equal(getPublicConnection().clientKey,publishable);
  } finally {
    if (originalDocument) Object.defineProperty(globalThis,'document',originalDocument);
    else delete globalThis.document;
  }

  const health = await readHealth(new Request('http://127.0.0.1/api/health',{headers:{authorization:token}}));
  assert.equal(health.status,200);
  assert.equal((await health.json()).checks.supabase,true);
  const auth = await checkAuthority(new Request('http://127.0.0.1/api/workspace/authority',{
    method:'POST',headers:{authorization:token,'x-dentaya-organization':organization},
  }));
  assert.equal(auth.status,200);
  assert.deepEqual(await auth.json(),{id:organization,userId:account,type:'academic',role:'owner'});
  assert.deepEqual(requests.map(request=>request.path),['/auth/v1/user','/auth/v1/user','/rest/v1/memberships','/rest/v1/organizations']);
  assert.ok(requests.every(request=>request.key===publishable && request.authorization===token));
});

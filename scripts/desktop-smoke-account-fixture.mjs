import {createServer} from 'node:http';
import * as fs from 'node:fs/promises';
import path from 'node:path';

export const desktopSignupFixture = Object.freeze({
  name: 'DentAYA Test User',
  email: 'registration@fixture.invalid',
  password: 'Synthetic-Password-42',
});

export async function prepareRecoveredAccountFixture(localAppData) {
  const key = 'sb_publishable_desktop-smoke-fixture-rc64';
  const version = '1.0.0-rc.64';
  const redirect = 'http://127.0.0.1:3210/workspace-entry';
  const calls = {requests: 0, browserPreflights: 0, validRequests: 0};
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('X-Supabase-Api-Version', '2024-01-01');
    // Deliberately omit CORS headers so a browser-origin request cannot stand in for native transport.
    if (request.method === 'OPTIONS') {
      calls.browserPreflights++;
      response.writeHead(204).end();
      return;
    }
    if (request.method !== 'POST' || url.pathname !== '/auth/v1/signup') {
      response.writeHead(404).end('{}');
      return;
    }
    calls.requests++;
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 8192) throw new Error('Unexpected fixture payload size.');
      }
      const {email, password, data} = JSON.parse(body);
      if (email !== desktopSignupFixture.email || password !== desktopSignupFixture.password ||
          data?.full_name !== desktopSignupFixture.name || request.headers.apikey !== key ||
          url.searchParams.get('redirect_to') !== redirect) {
        response.writeHead(422).end('{"message":"Unexpected fixture registration data"}');
        return;
      }
      calls.validRequests++;
      response.writeHead(200).end(JSON.stringify({id: '00000000-0000-4000-8000-000000000099', email, aud: 'authenticated', role: 'authenticated'}));
    } catch {
      response.writeHead(400).end('{"message":"Invalid fixture registration request"}');
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
  try {
    const build = path.join(localAppData, 'DentAYA', 'Builds', 'rc64-account-smoke');
    const dist = path.join(build, 'dist-desktop');
    const output = path.join(dist, 'fixture-release');
    const installer = path.join(output, `DentAYA-Setup-${version}.exe`);
    await fs.mkdir(output, {recursive: true});
    await fs.writeFile(path.join(build, '.env.local'), `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${key}\n`, {flag: 'wx'});
    await fs.writeFile(path.join(dist, 'latest-build.json'), JSON.stringify({version, buildId: 'account-smoke', output, installer}), {flag: 'wx'});
    return {url, key, redirect, calls, close};
  } catch (error) {
    await close();
    throw error;
  }
}

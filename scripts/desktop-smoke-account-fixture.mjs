import {createServer} from 'node:http';
import * as fs from 'node:fs/promises';
import path from 'node:path';

export const desktopSignupFixture = Object.freeze({
  name: 'DentAYA Test User',
  email: 'registration@fixture.invalid',
  password: 'Synthetic-Password-42',
});

const courierOrganization = {id: '00000000-0000-4000-8000-000000000090', name: 'Synthetic DentAYA Logistics', org_type: 'courier'};
const senderOrganization = {id: '00000000-0000-4000-8000-000000000080', name: 'Synthetic Laboratory', org_type: 'laboratory'};
const receiverOrganization = {id: '00000000-0000-4000-8000-000000000081', name: 'Synthetic Clinic', org_type: 'clinic'};
const courierUser = {id: '00000000-0000-4000-8000-000000000091', email: 'courier@fixture.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z'};
const courierDriver = {id: '00000000-0000-4000-8000-000000000092', user_id: courierUser.id, full_name: 'Synthetic Courier', vehicle_type: 'bicycle', plate: null, status: 'available'};
export const desktopCourierFixture = Object.freeze({
  email: courierUser.email,
  password: 'Synthetic-Courier-42',
  organizationId: courierOrganization.id,
  userId: courierUser.id,
  driverId: courierDriver.id,
  tracking: 'DYA-RC64-WIN-001',
});

async function readPayload(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 8192) throw new Error('Unexpected fixture payload size.');
  }
  return JSON.parse(body);
}

export async function prepareRecoveredAccountFixture(localAppData) {
  const key = 'sb_publishable_desktop-smoke-fixture-rc64';
  const version = '1.0.0-rc.64';
  const desktopOrigin = 'http://127.0.0.1:3210';
  const redirect = `${desktopOrigin}/workspace-entry`;
  const calls = {requests: 0, browserPreflights: 0, validRequests: 0};
  const courierCalls = {logins: 0, logouts: 0, authority: 0, driverReads: 0, shipmentReads: 0, forbiddenReads: 0, unexpectedWrites: 0};
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const accessToken = `${encode({alg: 'HS256', typ: 'JWT'})}.${encode({sub: courierUser.id, aud: 'authenticated', exp: expiresAt})}.synthetic`;
  const expectedAuthorization = `Bearer ${accessToken}`;
  const shipment = {
    id: '00000000-0000-4000-8000-000000000093', case_id: '00000000-0000-4000-8000-000000000094',
    from_org_id: senderOrganization.id, to_org_id: receiverOrganization.id, courier_org_id: courierOrganization.id,
    courier_driver_id: courierDriver.id, courier_name: courierDriver.full_name, tracking_code: desktopCourierFixture.tracking,
    status: 'pickup_requested', pickup_label: 'Synthetic Pickup', dropoff_label: 'Synthetic Dropoff',
    created_at: courierUser.created_at, updated_at: courierUser.created_at, pickup_at: null, delivered_at: null,
  };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('X-Supabase-Api-Version', '2024-01-01');
    const isRest = url.pathname.startsWith('/rest/v1/');
    if (isRest && request.headers.origin === desktopOrigin) {
      response.setHeader('Access-Control-Allow-Origin', desktopOrigin);
      response.setHeader('Access-Control-Allow-Headers', request.headers['access-control-request-headers'] ?? '*');
      response.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');
      response.setHeader('Access-Control-Expose-Headers', 'Content-Range');
    }
    // Only REST permits CORS. Native auth must reach the fixture without renderer preflights.
    if (request.method === 'OPTIONS') {
      if (!isRest) calls.browserPreflights++;
      response.writeHead(204).end();
      return;
    }
    if (request.method === 'POST' && url.pathname === '/auth/v1/signup') {
      calls.requests++;
      try {
        const {email, password, data} = await readPayload(request);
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
      return;
    }
    if (request.method === 'POST' && url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      try {
        const {email, password} = await readPayload(request);
        if (request.headers.apikey !== key || email !== desktopCourierFixture.email || password !== desktopCourierFixture.password) {
          response.writeHead(401).end('{"code":"invalid_credentials","message":"Invalid fixture credentials"}');
          return;
        }
        courierCalls.logins++;
        response.writeHead(200).end(JSON.stringify({access_token: accessToken, refresh_token: 'synthetic-courier-refresh', expires_in: 3600, expires_at: expiresAt, token_type: 'bearer', user: courierUser}));
      } catch {
        response.writeHead(400).end('{"message":"Invalid fixture login request"}');
      }
      return;
    }
    const authorized = request.headers.apikey === key && request.headers.authorization === expectedAuthorization;
    if (request.method === 'POST' && url.pathname === '/auth/v1/logout' && url.searchParams.get('scope') === 'local' && authorized) {
      courierCalls.logouts++;
      response.writeHead(204).end();
      return;
    }
    if (request.method === 'GET' && url.pathname === '/auth/v1/user' && authorized) {
      if (request.headers['x-client-info'] !== 'dentaya-desktop-auth') courierCalls.authority++;
      response.writeHead(200).end(JSON.stringify(courierUser));
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      courierCalls.unexpectedWrites++;
      response.writeHead(405).end('{}');
      return;
    }
    if (!isRest || !authorized) {
      response.writeHead(401).end('{}');
      return;
    }
    const rejectRead = () => {
      courierCalls.forbiddenReads++;
      response.writeHead(403).end('{}');
    };
    let rows = [];
    const table = url.pathname.slice('/rest/v1/'.length);
    if (table === 'memberships') rows = [{organization_id: courierOrganization.id, user_id: courierUser.id, role: 'courier', status: 'active'}];
    if (table === 'organizations') {
      rows = [courierOrganization, senderOrganization, receiverOrganization].filter(organization => {
        const selection = url.searchParams.get('id');
        return selection === `eq.${organization.id}` || (selection?.startsWith('in.(') && selection.slice(4, -1).split(',').includes(organization.id));
      });
    }
    if (table === 'courier_drivers') {
      if (url.searchParams.get('organization_id') !== `eq.${courierOrganization.id}` || url.searchParams.get('user_id') !== `eq.${courierUser.id}`) return rejectRead();
      courierCalls.driverReads++;
      rows = [courierDriver];
    }
    if (table === 'shipments') {
      if (url.searchParams.get('courier_org_id') !== `eq.${courierOrganization.id}` || url.searchParams.get('courier_driver_id') !== `in.(${courierDriver.id})`) return rejectRead();
      courierCalls.shipmentReads++;
      rows = [shipment];
    }
    if (table === 'patients' || table === 'cases') return rejectRead();
    response.setHeader('Content-Range', rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0');
    const single = request.headers.accept?.includes('application/vnd.pgrst.object+json');
    response.writeHead(200).end(JSON.stringify(single ? rows[0] ?? null : rows));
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
    return {url, key, redirect, calls, courierCalls, close};
  } catch (error) {
    await close();
    throw error;
  }
}

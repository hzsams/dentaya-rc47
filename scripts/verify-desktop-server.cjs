const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const http = require('node:http');
const {setTimeout: delay} = require('node:timers/promises');
const {test} = require('node:test');
const {createDesktopServer} = require('../electron/desktop-server.cjs');

async function listen(responseHandler) {
  const server = http.createServer(responseHandler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function freePort() {
  const server = await listen();
  const {port} = server.address();
  const closed = once(server, 'close');
  server.close();
  await closed;
  return port;
}

const childScript = `
  const http = require('node:http');
  const [port, bootId, mode] = process.argv.slice(1);
  if (mode === 'exit') process.exit(3);
  http.createServer((req, res) => {
    if (req.url !== '/api/desktop/runtime-health') return res.writeHead(404).end();
    if (mode === 'hang') return;
    res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({bootId: mode === 'wrong' ? 'unrelated' : bootId}));
  }).listen(Number(port), '127.0.0.1');
`;

function fixture(t, port, modes = []) {
  const children = [];
  const bootIds = [];
  const events = [];
  const failures = [];
  const supervisor = createDesktopServer({
    baseUrl: `http://127.0.0.1:${port}`,
    startupTimeoutMs: 3500,
    recoveryTimeoutMs: 3500,
    pollIntervalMs: 25,
    log: event => events.push(event),
    onRecoveryFailed: error => failures.push(error.code),
    spawnServer({bootId}) {
      const mode = modes[children.length] ?? 'normal';
      const child = spawn(process.execPath, ['-e', childScript, String(port), bootId, mode], {stdio:'ignore'});
      children.push(child);
      bootIds.push(bootId);
      return child;
    },
  });
  t.after(() => {
    supervisor.stop();
    for (const child of children) {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    }
  });
  return {supervisor, children, bootIds, events, failures};
}

async function waitFor(condition) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'Timed out while waiting for the supervisor lifecycle');
    await delay(20);
  }
}

test('packaged startup refuses to spawn or adopt a different loopback listener', async t => {
  const listener = await listen((_request, response) => response.writeHead(418).end('foreign'));
  t.after(() => listener.close());
  const run = fixture(t, listener.address().port);
  await assert.rejects(run.supervisor.start(), {code:'DESKTOP_PORT_IN_USE'});
  assert.equal(run.children.length, 0);
});

test('a child exit before ready rejects startup and does not restart an incomplete launch', async t => {
  const run = fixture(t, await freePort(), ['exit']);
  await assert.rejects(run.supervisor.start(), {code:'DESKTOP_SERVER_EXITED'});
  assert.equal(run.children.length, 1);
  assert.ok(!run.events.includes('DESKTOP_SERVER_READY'));
});

test('a listening child with the wrong launch identity is rejected', async t => {
  const run = fixture(t, await freePort(), ['wrong']);
  await assert.rejects(run.supervisor.start(), {code:'DESKTOP_RUNTIME_IDENTITY'});
  assert.equal(run.children.length, 1);
  assert.ok(!run.events.includes('DESKTOP_SERVER_READY'));
});

test('an unexpected exit after ready recovers once on the same port with a new identity', async t => {
  const port = await freePort();
  const run = fixture(t, port);
  await run.supervisor.start();
  assert.equal(run.children.length, 1);
  assert.match(run.bootIds[0], /^[a-f0-9]{64}$/);
  run.children[0].kill();
  await waitFor(() => run.events.filter(event => event === 'DESKTOP_SERVER_READY').length === 2);
  assert.equal(run.children.length, 2);
  assert.notEqual(run.bootIds[0], run.bootIds[1]);
  run.children[1].kill();
  await waitFor(() => run.failures.length === 1);
  assert.deepEqual(run.failures, ['DESKTOP_RESTART_EXHAUSTED']);
  assert.equal(run.children.length, 2);
});

test('stopping a ready child is intentional and does not trigger recovery', async t => {
  const run = fixture(t, await freePort());
  await run.supervisor.start();
  const exited = once(run.children[0], 'exit');
  run.supervisor.stop();
  await exited;
  assert.equal(run.children.length, 1);
  assert.equal(run.failures.length, 0);
});

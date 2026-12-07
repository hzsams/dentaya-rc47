const {randomBytes} = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const {setTimeout: delay} = require('node:timers/promises');

const READY_PATH = '/api/desktop/runtime-health';
const MAX_READY_BYTES = 1024;

function startupError(code) {
  return Object.assign(new Error(code), {code});
}

function checkFreePort(endpoint, signal) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({
      host: endpoint.hostname,
      port: Number(endpoint.port),
      signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
    });
    socket.once('connect', () => {
      socket.destroy();
      reject(startupError('DESKTOP_PORT_IN_USE'));
    });
    socket.once('error', error => {
      if (signal.aborted) reject(signal.reason);
      else if (error.code === 'ECONNREFUSED') resolve();
      else reject(startupError('DESKTOP_PORT_CHECK_FAILED'));
    });
  });
}

function healthCheck(url, bootId, signal) {
  return new Promise((resolve, reject) => {
    const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(1500)]);
    const unavailable = () => {
      if (signal.aborted) reject(signal.reason);
      else resolve(false);
    };
    const request = http.get(url, {agent: false, signal: probeSignal}, response => {
      let body = '';
      const wrongServer = () => {
        reject(startupError('DESKTOP_RUNTIME_IDENTITY'));
        response.destroy();
      };
      response.once('error', unavailable);
      response.once('aborted', unavailable);
      if (response.statusCode !== 200) {
        wrongServer();
        return;
      }
      response.setEncoding('utf8');
      response.on('data', chunk => {
        body += chunk;
        if (Buffer.byteLength(body) > MAX_READY_BYTES) wrongServer();
      });
      response.once('end', () => {
        try {
          const result = JSON.parse(body);
          if (result && typeof result === 'object' && !Array.isArray(result) &&
              Object.keys(result).length === 1 && result.bootId === bootId) {
            resolve(true);
            return;
          }
        } catch { /* A foreign HTTP service need not return JSON. */ }
        wrongServer();
      });
    });
    request.once('error', unavailable);
  });
}

function createDesktopServer({
  baseUrl,
  spawnServer,
  log = () => {},
  onRecoveryFailed = () => {},
  startupTimeoutMs = 90000,
  recoveryTimeoutMs = 20000,
  pollIntervalMs = 200,
}) {
  const endpoint = new URL(baseUrl);
  if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || !endpoint.port) {
    throw startupError('DESKTOP_LOOPBACK_REQUIRED');
  }
  const healthUrl = new URL(READY_PATH, endpoint);
  const lifetime = new AbortController();
  let current = null;
  let started = null;
  let recoveryAvailable = true;

  function kill(child) {
    try { child.kill(); } catch { /* The process may have already exited. */ }
  }

  async function recover() {
    if (lifetime.signal.aborted) return;
    if (!recoveryAvailable) {
      const error = startupError('DESKTOP_RESTART_EXHAUSTED');
      log(error.code);
      onRecoveryFailed(error);
      return;
    }
    recoveryAvailable = false;
    log('DESKTOP_SERVER_RESTART');
    try {
      await launch(recoveryTimeoutMs);
    } catch (error) {
      if (!lifetime.signal.aborted) {
        log(error.code);
        onRecoveryFailed(error);
      }
    }
  }

  async function launch(timeoutMs) {
    const deadline = AbortSignal.timeout(timeoutMs);
    const setup = AbortSignal.any([lifetime.signal, deadline]);
    let state;
    try {
      await checkFreePort(endpoint, setup);
      setup.throwIfAborted();
      const bootId = randomBytes(32).toString('hex');
      let child;
      try {
        child = spawnServer({bootId});
      } catch {
        throw startupError('DESKTOP_SERVER_SPAWN_FAILED');
      }
      state = {child, ready: false, lifetime: new AbortController()};
      current = state;
      function lost(code) {
        if (state.lifetime.signal.aborted) return;
        log(code);
        state.lifetime.abort(startupError(code));
        if (current === state) {
          current = null;
          if (state.ready) void recover();
        }
      }
      child.once('error', () => lost('DESKTOP_SERVER_SPAWN_FAILED'));
      child.once('exit', () => lost('DESKTOP_SERVER_EXITED'));
      const signal = AbortSignal.any([setup, state.lifetime.signal]);
      while (!(await healthCheck(healthUrl, bootId, signal))) {
        await delay(pollIntervalMs, undefined, {signal});
      }
      signal.throwIfAborted();
      state.ready = true;
      log('DESKTOP_SERVER_READY');
    } catch (error) {
      if (state && current === state) {
        current = null;
        state.lifetime.abort(startupError('DESKTOP_SERVER_STOPPED'));
        kill(state.child);
      }
      if (lifetime.signal.aborted) throw lifetime.signal.reason;
      if (deadline.aborted) throw startupError('DESKTOP_SERVER_TIMEOUT');
      if (error.name === 'AbortError' && state?.lifetime.signal.aborted) {
        throw state.lifetime.signal.reason;
      }
      throw error;
    }
  }

  return {
    start() {
      if (!started) {
        started = launch(startupTimeoutMs).catch(error => {
          if (!lifetime.signal.aborted) log(error.code);
          throw error;
        });
      }
      return started;
    },
    stop() {
      if (lifetime.signal.aborted) return;
      lifetime.abort(startupError('DESKTOP_SERVER_STOPPED'));
      const state = current;
      current = null;
      if (state) {
        state.lifetime.abort(lifetime.signal.reason);
        kill(state.child);
      }
    },
  };
}

module.exports = {createDesktopServer};

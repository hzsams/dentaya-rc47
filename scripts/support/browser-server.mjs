import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

// All application tests using this helper intercept a synthetic Supabase
// endpoint. The real HTTP transport test needs a dynamic port and runs alone.
export function browserServerArgs(port) {
  if (process.env.DENTAYA_BROWSER_SERVER === 'standalone') {
    return [fileURLToPath(import.meta.url), String(port)];
  }
  return ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid fixture port');
  const chunks = new URL('../../.next/standalone/.next/static/chunks/', import.meta.url);
  const endpoint = 'http://127.0.0.1:54321';
  const key = 'synthetic-test-key';
  const fixture = readdirSync(chunks).some(file => {
    if (!file.endsWith('.js')) return false;
    const source = readFileSync(new URL(file, chunks), 'utf8');
    return source.includes(endpoint) && source.includes(key);
  });
  if (!fixture) throw Error('Use the isolated browser test build with the loopback endpoint and synthetic key.');
  Object.assign(process.env, {
    PORT: String(port), HOSTNAME: '127.0.0.1', NEXT_PUBLIC_SUPABASE_URL: endpoint,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: key, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
  });
  await import('../../.next/standalone/server.js');
}

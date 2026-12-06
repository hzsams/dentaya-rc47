import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopAccountBuildError as validate } from './validate-desktop-account-build.mjs';

const url = 'https://test-fixture.supabase.co';
const publishable = 'sb_publishable_plausible-fixture-1234';
const jwt = role => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.fixture`;
const configured = { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable };
assert.equal(validate(configured), null);
assert.equal(validate({ NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') }), null);
assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }), null);
assert.equal(validate({}), 'ACCOUNT_CONFIGURATION_MISSING');
assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ' ' }), 'ACCOUNT_CONFIGURATION_MISSING');
for (const invalid of ['http://test-fixture.supabase.co', 'https://user:pass@test-fixture.supabase.co', 'https://example.invalid', url + '#fragment']) {
  assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_URL: invalid }), 'ACCOUNT_URL_INVALID');
}
assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fixture_not_public_123' }), 'ACCOUNT_PUBLISHABLE_KEY_INVALID');
assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('service_role') }), 'ACCOUNT_ANON_KEY_INVALID');
assert.equal(validate({ ...configured, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('authenticated') }), 'ACCOUNT_ANON_KEY_INVALID');

const script = fileURLToPath(new URL('./validate-desktop-account-build.mjs', import.meta.url));
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('NEXT_PUBLIC_SUPABASE_')));
const dir = mkdtempSync(join(tmpdir(), 'dentaya-account-build-'));
try {
  const file = join(dir, 'original account config.env.local');
  writeFileSync(file, `NEXT_PUBLIC_SUPABASE_URL="${url}"\r\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${publishable}\r\n`);
  const result = spawnSync(process.execPath, [script, file], { env: cleanEnv, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.ok(!result.stdout.includes(publishable));
  const privileged = jwt('service_role');
  const refused = spawnSync(process.execPath, [script, file], {
    env: { ...cleanEnv, NEXT_PUBLIC_SUPABASE_ANON_KEY: privileged }, encoding: 'utf8',
  });
  assert.equal(refused.status, 1);
  assert.ok(!refused.stderr.includes(privileged));
  assert.equal(spawnSync(process.execPath, [script, join(dir, 'missing.env')], { env: cleanEnv }).status, 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('PASS: the connected Windows build accepts valid public settings and blocks missing, invalid or privileged credentials without printing values.');

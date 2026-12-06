import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const publishableKey = /^sb_publishable_[A-Za-z0-9_-]{16,256}$/;
const legacyKey = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function isAnonKey(value) {
  if (value.length > 4096 || !legacyKey.test(value)) return false;
  try {
    const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8'));
    return payload?.role === 'anon';
  } catch {
    return false;
  }
}

function isAccountUrl(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.hostname.endsWith('.invalid')) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function desktopAccountBuildError(env) {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const publishable = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  const anon = (env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  if (publishable && !publishableKey.test(publishable)) return 'ACCOUNT_PUBLISHABLE_KEY_INVALID';
  if (anon && !isAnonKey(anon)) return 'ACCOUNT_ANON_KEY_INVALID';
  if (!url || (!publishable && !anon)) return 'ACCOUNT_CONFIGURATION_MISSING';
  if (!isAccountUrl(url)) return 'ACCOUNT_URL_INVALID';
  return null;
}

const errors = {
  ACCOUNT_CONFIGURATION_MISSING: 'Kurum bağlantısı eksik. Çalışan DentAYA projesinin Supabase URL ve publishable (veya anon) anahtarı gerekli.',
  ACCOUNT_URL_INVALID: 'Kurum bağlantısı adresi geçersiz. DentAYA projesinin Supabase HTTPS adresini kullanın.',
  ACCOUNT_PUBLISHABLE_KEY_INVALID: 'Herkese açık publishable anahtar geçersiz. Supabase API ayarlarında publishable anahtarı seçin.',
  ACCOUNT_ANON_KEY_INVALID: 'Herkese açık anon anahtar geçersiz. Eski API anahtarları kullanılıyorsa anon rolündeki anahtarı seçin.',
};

function main() {
  let env = process.env;
  if (process.argv[2]) {
    try {
      env = { ...parseEnv(readFileSync(process.argv[2], 'utf8')), ...process.env };
    } catch {
      console.error('Kurum bağlantısı dosyası okunamadı. Çalışan DentAYA projesindeki .env.local dosyasını seçin.');
      process.exitCode = 1;
      return;
    }
  }
  const error = desktopAccountBuildError(env);
  if (error) {
    console.error(errors[error]);
    process.exitCode = 1;
    return;
  }
  console.log('Kurum bağlantısı için gerekli derleme ayarları doğrulandı.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

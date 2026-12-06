import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function writeDesktopAccountDiagnostic(destination) {
  const source = readFileSync(new URL('./diagnose-desktop-account.ps1', import.meta.url), 'utf8');
  const launcher = String.raw`@echo off
setlocal DisableDelayedExpansion
set "DENTAYA_ACCOUNT_PROBE_FILE=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$text = Get-Content -LiteralPath $env:DENTAYA_ACCOUNT_PROBE_FILE -Raw -Encoding UTF8; $marker = [regex]::Match($text, '(?m)^# DENTAYA-PS-BEGIN\r?\n'); if (-not $marker.Success) { exit 1 }; & ([scriptblock]::Create($text.Substring($marker.Index + $marker.Length)))"
set "DENTAYA_PROBE_EXIT=%errorlevel%"
if /i "%~1"=="--no-pause" exit /b %DENTAYA_PROBE_EXIT%
echo.
echo SONUC satirini kopyalayip paylasabilirsin.
pause >nul
exit /b %DENTAYA_PROBE_EXIT%
# DENTAYA-PS-BEGIN
`;
  writeFileSync(destination, (launcher + source).replace(/\r?\n/g, '\r\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Specify the destination CMD file.');
  writeDesktopAccountDiagnostic(process.argv[2]);
}

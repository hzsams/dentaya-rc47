import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { smokeWindowsDesktop } from './smoke-windows-desktop.mjs';
import { sha256 } from './verify-windows-artifact.mjs';

// NSIS writes shortcuts and registry entries. Only run on a disposable,
// hosted Windows runner, never on the machine used to build from the CMD.
assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.DENTAYA_RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY?.toLowerCase(), 'hzsams/dentaya-rc47');
assert.ok(process.env.RUNNER_TEMP);
const directory = path.resolve('ci-artifacts/windows-release');
const receipt = JSON.parse(await readFile(path.join(directory, 'windows-build-receipt.json'), 'utf8'));
assert.equal(receipt.pass, true);
assert.equal(receipt.commit, process.env.GITHUB_SHA);
assert.equal(receipt.desktopSmoke.accountAccess.mode, 'recovered');
assert.match(receipt.installer.file, /^DentAYA-Setup-1\.0\.0-rc\.\d+\.exe$/);
const setup = path.join(directory, receipt.installer.file);
assert.equal(await sha256(setup), receipt.installer.sha256);
const target = path.join(await mkdtemp(path.join(process.env.RUNNER_TEMP, 'dy-install-')), 'DentAYA');
const executable = path.join(target, 'DentAYA.exe');
const uninstaller = path.join(target, 'Uninstall DentAYA.exe');
assert.equal(existsSync(target), false);

const run = promisify(execFile);
const options = { shell: false, windowsHide: true, timeout: 180000 };
await run(setup, ['/S', '/currentuser', '/D=' + target], options);
assert.equal(await sha256(executable), receipt.executable.sha256);
assert.equal(await sha256(path.join(target, 'resources/app.asar')), receipt.payload.asarSha256);
const desktop = await smokeWindowsDesktop({ executable, accountMode: 'recovered' });
assert.equal(desktop.pass, true);
await run(uninstaller, ['/S', '/currentuser'], options);
// NSIS may launch a temporary copy of the uninstaller and exit first.
for (let tick = 0; tick < 120 && existsSync(executable); tick++) await delay(500);
assert.equal(existsSync(executable), false, 'The isolated installation must be removed.');
const report = {
  commit: receipt.commit, version: receipt.version, installer: receipt.installer,
  install: true, installedExeAndAsarMatch: true, desktop, uninstall: true,
};
await writeFile(path.join(directory, 'windows-install-smoke.json'), JSON.stringify(report, null, 2) + '\n');
console.log('PASS: NSIS clean install, installed x64 EXE and ASAR, fresh-profile smoke and uninstall.');

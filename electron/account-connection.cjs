'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {parseEnv} = require('node:util');
const {normalizeDesktopAccountConnection} = require('./account-public-config.cjs');

const supportedBuilds = new Map([['rc64', '1.0.0-rc.64'], ['rc65', '1.0.0-rc.65'], ['rc66', '1.0.0-rc.66']]);
const maxConfigBytes = 128 * 1024;

function isWithin(parent, candidate) {
    const relative = path.relative(parent, candidate);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function readSmallFile(file) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > maxConfigBytes) return null;
    return {contents: fs.readFileSync(file, 'utf8'), modified: stat.mtimeMs};
}

function readCompletion(build, version) {
    const installerName = `DentAYA-Setup-${version}.exe`;
    const dist = path.join(build, 'dist-desktop');
    if (!fs.lstatSync(dist).isDirectory()) return null;
    const receipt = readSmallFile(path.join(dist, 'latest-build.json'));
    if (!receipt) return null;
    const data = JSON.parse(receipt.contents);
    if (data?.version !== version || typeof data.buildId !== 'string' || !data.buildId.trim()) return null;
    if (typeof data.output !== 'string' || !path.isAbsolute(data.output) || !isWithin(dist, data.output)) return null;
    if (typeof data.installer !== 'string' || !path.isAbsolute(data.installer) || !isWithin(data.output, data.installer)) return null;
    if (path.basename(data.installer).toLowerCase() !== installerName.toLowerCase()) return null;
    return {build, modified: receipt.modified};
}

function readPublicConfig(build) {
    const file = readSmallFile(path.join(build, '.env.local'));
    if (!file) return null;
    const configuration = parseEnv(file.contents);
    const publishable = configuration.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    return normalizeDesktopAccountConnection({
        url: configuration.NEXT_PUBLIC_SUPABASE_URL,
        key: publishable || configuration.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        kind: publishable ? 'publishable' : 'anon',
    });
}

function readDesktopAccountConnection({localAppData = process.env.LOCALAPPDATA} = {}) {
    if (!localAppData || !path.isAbsolute(localAppData)) return null;
    const buildsPath = path.join(localAppData, 'DentAYA', 'Builds');
    let entries;
    try {
        if (!fs.lstatSync(path.dirname(buildsPath)).isDirectory() || !fs.lstatSync(buildsPath).isDirectory()) return null;
        entries = fs.readdirSync(buildsPath, {withFileTypes:true});
    } catch {
        return null;
    }
    const recent = [];
    for (const entry of entries) {
        const version = supportedBuilds.get(entry.name.slice(0, entry.name.indexOf('-')));
        if (!entry.isDirectory() || !version || !entry.name.includes('-')) continue;
        try {
            const completed = readCompletion(path.join(buildsPath, entry.name), version);
            if (completed) recent.push(completed);
        } catch { /* Ignore incomplete and unreadable builds. */ }
    }
    recent.sort((first, second) => second.modified - first.modified || second.build.localeCompare(first.build));
    for (const {build} of recent) {
        try {
            const config = readPublicConfig(build);
            if (config) return config;
        } catch { /* Read the next completed build with a valid public configuration. */ }
    }
    return null;
}

module.exports = {readDesktopAccountConnection};

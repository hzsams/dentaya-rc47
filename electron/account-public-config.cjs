'use strict';

const publishableKey = /^sb_publishable_[A-Za-z0-9_-]{16,256}$/;
const legacyKey = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function isAnonKey(key) {
    if (key.length > 4096 || !legacyKey.test(key)) return false;
    try {
        const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(payload))?.role === 'anon';
    } catch {
        return false;
    }
}

function normalizeDesktopAccountConnection(input) {
    if (!input || typeof input.url !== 'string' || typeof input.key !== 'string') return null;
    const key = input.key.trim();
    if (input.kind === 'publishable' ? !publishableKey.test(key) : input.kind !== 'anon' || !isAnonKey(key)) return null;
    try {
        const url = new URL(input.url.trim());
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (url.username || url.password || url.search || url.hash || url.hostname.endsWith('.invalid')) return null;
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
        // The local desktop renderer must never pass account requests back to itself.
        if (loopback && url.port === '3210') return null;
        return {url: url.href.replace(/\/$/, ''), key, kind: input.kind};
    } catch {
        return null;
    }
}

module.exports = {normalizeDesktopAccountConnection};

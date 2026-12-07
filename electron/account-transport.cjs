'use strict';

const operations = new Map([
    ['/auth/v1/signup', new Set(['POST'])],
    ['/auth/v1/recover', new Set(['POST'])],
    ['/auth/v1/token', new Set(['POST'])],
    ['/auth/v1/logout', new Set(['POST'])],
    ['/auth/v1/user', new Set(['GET','PUT'])],
    ['/auth/v1/settings', new Set(['GET'])],
    ['/auth/v1/verify', new Set(['POST'])],
]);
const localRedirects = new Set(['http://127.0.0.1:3210/workspace-entry','http://127.0.0.1:3210/auth/recovery']);
const queryRules = {
    '/auth/v1/signup': {redirect_to: value => localRedirects.has(value)},
    '/auth/v1/recover': {redirect_to: value => localRedirects.has(value)},
    '/auth/v1/token': {grant_type: value => ['password','refresh_token','pkce'].includes(value)},
    '/auth/v1/logout': {scope: value => ['local','global','others'].includes(value)},
};

function accountPath(value, method) {
    if (typeof value !== 'string' || value.length > 600 || !value.startsWith('/auth/v1/')) return null;
    try {
        const parsed = new URL(value, 'http://dentaya.invalid');
        if (parsed.origin !== 'http://dentaya.invalid' || parsed.hash || !operations.get(parsed.pathname)?.has(method)) return null;
        const rules = queryRules[parsed.pathname] || {};
        const seen = new Set();
        for (const [key, item] of parsed.searchParams) {
            if (seen.has(key) || !Object.hasOwn(rules,key) || !rules[key](item)) return null;
            seen.add(key);
        }
        return parsed;
    } catch {
        return null;
    }
}

async function boundedResponse(response) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    try {
        for (;;) {
            const {value,done} = await reader.read();
            if (done) return text + decoder.decode();
            size += value.byteLength;
            if (size > 256_000) throw Error('ACCOUNT_RESPONSE_TOO_LARGE');
            text += decoder.decode(value,{stream:true});
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

function createAccountTransport(connection, {fetchImpl = fetch} = {}) {
    return async input => {
        if (!connection) return {ok:false,error:'ACCOUNT_UNAVAILABLE'};
        const method = input?.method;
        const requested = accountPath(input?.path,method);
        const body = input?.body;
        const authorization = input?.authorization;
        if (!requested || (method === 'GET' && body != null) ||
            (body != null && (typeof body !== 'string' || Buffer.byteLength(body) > 24_000)) ||
            (authorization != null && (typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9_.-]{16,8192}$/.test(authorization)))) {
            return {ok:false,error:'ACCOUNT_INVALID_REQUEST'};
        }
        const upstream = new URL(requested.pathname.slice(1) + requested.search,connection.url.replace(/\/$/,'') + '/');
        try {
            const response = await fetchImpl(upstream.href, {
                method,
                headers:{
                    apikey:connection.key,
                    authorization:authorization || `Bearer ${connection.key}`,
                    'x-client-info':'dentaya-desktop-auth',
                    'x-supabase-api-version':'2024-01-01',
                    ...(body != null ? {'content-type':'application/json;charset=UTF-8'} : {}),
                },
                body:body ?? undefined,
                credentials:'omit',
                redirect:'error',
                signal:AbortSignal.timeout(15000),
            });
            const status = response.status;
            if (status < 200 || status > 599 || (status >= 300 && status < 400)) return {ok:false,error:'ACCOUNT_UNAVAILABLE'};
            return {
                ok:true, status, body:await boundedResponse(response),
                contentType:response.headers.get('content-type')?.slice(0,128) || 'application/json',
                apiVersion:response.headers.get('x-supabase-api-version')?.slice(0,32) || '',
            };
        } catch {
            return {ok:false,error:'ACCOUNT_UNAVAILABLE'};
        }
    };
}

module.exports = {createAccountTransport};

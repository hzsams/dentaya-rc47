'use strict';

const policy = require('./workspace-policy.json');

const organizationIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_.-]{20,8000}$/;
const roles = new Set(['owner', 'admin', 'dentist', 'assistant', 'technician', 'courier', 'viewer']);

function createWorkspaceAuthority({baseUrl, fetchImpl = fetch, onScopeExit = () => {}}) {
    const bindings = new Map();

    function clear(owner) {
        const old = bindings.get(owner);
        bindings.delete(owner);
        if (old) onScopeExit(owner);
    }

    async function verify(owner, binding, day) {
        if (!binding || bindings.get(owner) !== binding) return null;
        if (!day && binding.pending) return binding.pending;
        const request = (async () => {
            try {
                const response = await fetchImpl(new URL('/api/workspace/authority', baseUrl), {
                    method: 'POST',
                    headers: {authorization: `Bearer ${binding.token}`, 'x-dentaya-organization': binding.organizationId,
                        ...(day ? {'x-dentaya-day-start':day.start,'x-dentaya-day-end':day.end} : {})},
                    redirect: 'error',
                    signal: AbortSignal.timeout(10000),
                });
                if (bindings.get(owner) !== binding) return null;
                if (!response.ok) {
                    if ([401, 403].includes(response.status)) clear(owner);
                    return null;
                }
                const scope = await response.json();
                if (bindings.get(owner) !== binding || scope.id !== binding.organizationId ||
                    !organizationIdPattern.test(scope.userId) || !Object.hasOwn(policy, scope.type) || !roles.has(scope.role)) return null;
                if (binding.scope && (scope.userId !== binding.scope.userId || scope.role !== binding.scope.role || scope.type !== binding.scope.type)) onScopeExit(owner);
                const {summary, ...verified} = scope;
                binding.scope = verified;
                return day ? {...verified, summary} : verified;
            } catch {
                return null;
            }
        })();
        if (!day) {
            binding.pending = request;
            void request.finally(() => { if (binding.pending === request) binding.pending = null; });
        }
        return request;
    }

    async function bind(owner, input) {
        if (input === null) {
            clear(owner);
            return {ok: true};
        }
        if (typeof input?.organizationId !== 'string' || !organizationIdPattern.test(input.organizationId) ||
            typeof input?.accessToken !== 'string' || !tokenPattern.test(input.accessToken)) return {ok: false};
        const active = bindings.get(owner);
        if (active?.organizationId === input.organizationId && active.token === input.accessToken) {
            active.windowScoped = input.windowScoped === true;
            return {ok: Boolean(await verify(owner, active))};
        }
        if (active && active.organizationId !== input.organizationId) clear(owner);
        const binding = {organizationId: input.organizationId, token: input.accessToken, windowScoped: input.windowScoped === true, pending: null, scope: active?.organizationId === input.organizationId ? active.scope : null};
        bindings.set(owner, binding);
        return {ok: Boolean(await verify(owner, binding))};
    }

    return {
        bind, clear,
        verify: (owner, day) => verify(owner, bindings.get(owner), day),
        isWindowScoped: owner => bindings.get(owner)?.windowScoped === true,
    };
}

module.exports = {createWorkspaceAuthority};

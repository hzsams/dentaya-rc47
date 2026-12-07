type AccountRequest = {path:string;method:string;body?:string;authorization?:string};
type AccountResult = {ok:true;status:number;body:string;contentType:string;apiVersion:string} | {ok:false;error:string};
export type DesktopAccountBridge = (input:AccountRequest) => Promise<AccountResult>;

const accountEndpoints = new Set(['signup','recover','token','logout','user','settings','verify']);

export function desktopAccountFetch(projectUrl: string, request: DesktopAccountBridge): typeof fetch {
    const project = new URL(projectUrl.replace(/\/$/,'') + '/');
    const prefix = new URL('auth/v1/',project).pathname;
    return async (input, init) => {
        let target: URL;
        try { target = new URL(input instanceof Request ? input.url : input.toString()); }
        catch { return fetch(input,init); }
        if (target.origin !== project.origin || !target.pathname.startsWith(prefix) ||
            !accountEndpoints.has(target.pathname.slice(prefix.length))) return fetch(input,init);
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        const body = init?.body ?? (input instanceof Request && input.body ? await input.text() : undefined);
        if (body != null && typeof body !== 'string') throw new TypeError('ACCOUNT_INVALID_REQUEST');
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        signal?.throwIfAborted();
        const result = await request({
            path:'/auth/v1/' + target.pathname.slice(prefix.length) + target.search,
            method:init?.method ?? (input instanceof Request ? input.method : 'GET'),
            body:body ?? undefined,
            authorization:headers.get('authorization') ?? undefined,
        });
        signal?.throwIfAborted();
        if (!result.ok) throw new TypeError(result.error);
        const responseHeaders = new Headers({'content-type':result.contentType});
        if (result.apiVersion) responseHeaders.set('x-supabase-api-version',result.apiVersion);
        return new Response([204,205,304].includes(result.status) ? null : result.body,{status:result.status,headers:responseHeaders});
    };
}

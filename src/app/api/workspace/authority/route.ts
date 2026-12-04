import { createClient } from '@supabase/supabase-js';
import { readAyaWorkspaceSummary } from '@/lib/server/aya-workspace-summary';
import { resolvePublicConnection } from '@/lib/public-connection';
import policy from '../../../../../electron/workspace-policy.json';

export const runtime = 'nodejs';
const response = (data: unknown, status = 200) => Response.json(data, {status,headers:{'Cache-Control':'no-store'}});
const configuration = resolvePublicConnection({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});

export async function POST(request: Request) {
    const token = request.headers.get('authorization');
    const id = request.headers.get('x-dentaya-organization');
    if (!token || !/^Bearer [A-Za-z0-9_.-]{20,8000}$/.test(token) || !id || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return response({error:'ACCESS_REQUIRED'},401);
    if (!configuration.isConfigured) return response({error:'ACCESS_UNAVAILABLE'},503);

    try {
        const signal = AbortSignal.any([request.signal,AbortSignal.timeout(9000)]);
        const client = createClient(configuration.clientUrl,configuration.clientKey,{
            auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
            global:{headers:{Authorization:token},fetch:(input,init) => fetch(input,{...init,signal})},
        });
        const {data:{user}} = await client.auth.getUser(token.slice(7));
        if (!user) return response({error:'ACCESS_REQUIRED'},401);
        const {data:membership,error} = await client.from('memberships').select('role')
            .eq('user_id',user.id).eq('organization_id',id).eq('status','active').maybeSingle();
        if (error) return response({error:'ACCESS_UNAVAILABLE'},503);
        if (!membership) return response({error:'ACCESS_DENIED'},403);
        const {data:organization,error:orgError} = await client.from('organizations').select('org_type').eq('id',id).maybeSingle();
        if (orgError) return response({error:'ACCESS_UNAVAILABLE'},503);
        if (!organization || !Object.hasOwn(policy,organization.org_type)) return response({error:'ACCESS_DENIED'},403);
        const scope = {id,userId:user.id,type:organization.org_type,role:membership.role};
        const start = request.headers.get('x-dentaya-day-start'), end = request.headers.get('x-dentaya-day-end');
        if (!start || !end) return response(scope);
        const startMs = Date.parse(start), endMs = Date.parse(end);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || Math.abs(startMs-Date.now()) > 36*60*60*1000 ||
            endMs-startMs < 23*60*60*1000 || endMs-startMs > 25*60*60*1000) return response({error:'INVALID_DAY'},400);
        const summary = await readAyaWorkspaceSummary(client,scope,{start,end});
        return response({...scope,summary});
    } catch {
        return response({error:'ACCESS_UNAVAILABLE'},503);
    }
}

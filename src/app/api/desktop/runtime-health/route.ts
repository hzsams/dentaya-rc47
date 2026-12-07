export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
    const bootId = process.env.DENTAYA_DESKTOP_BOOT_ID;
    const headers = {'Cache-Control':'no-store'};
    if (!bootId || !/^[a-f\d]{32,64}$/.test(bootId)) {
        return Response.json({error:'DESKTOP_RUNTIME_UNAVAILABLE'},{status:404,headers});
    }
    return Response.json({bootId},{headers});
}

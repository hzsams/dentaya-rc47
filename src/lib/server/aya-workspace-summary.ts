import type { SupabaseClient } from '@supabase/supabase-js';

export async function readAyaWorkspaceSummary(
    client: SupabaseClient, scope: { id: string; userId: string; type: string; role: string },
    day: { start: string; end: string },
) {
    if (scope.type === 'clinic' && ['owner','admin','dentist','assistant'].includes(scope.role)) {
        const appointments = (status: string) => client.from('appointments').select('id',{count:'exact',head:true})
            .eq('organization_id',scope.id).eq('status',status).gte('scheduled_at',day.start).lt('scheduled_at',day.end);
        const [scheduled, confirmed, completed, cancelled] = await Promise.all([
            appointments('scheduled'), appointments('confirmed'), appointments('completed'), appointments('cancelled'),
        ]);
        if ([scheduled,confirmed,completed,cancelled].some(result=>result.error || result.count === null)) return null;
        return {kind:'clinicAppointments',day,scheduled:scheduled.count,confirmed:confirmed.count,completed:completed.count,cancelled:cancelled.count};
    }
    if (scope.type !== 'courier' || !['owner','admin','courier'].includes(scope.role)) return null;

    let driverIds: string[] | null = null;
    if (scope.role === 'courier') {
        const {data,error} = await client.from('courier_drivers').select('id').eq('organization_id',scope.id).eq('user_id',scope.userId);
        if (error) return null;
        driverIds = data?.map(row=>row.id) ?? [];
    }
    if (driverIds?.length === 0) return {kind:'courierShipments',day,pendingPickup:0,onTheWay:0,delivered:0};
    const shipments = (statuses: string[]) => {
        const query = client.from('shipments').select('id',{count:'exact',head:true}).eq('courier_org_id',scope.id).in('status',statuses);
        return driverIds ? query.in('courier_driver_id',driverIds) : query;
    };
    const [pickup, transit, delivered] = await Promise.all([
        shipments(['created','pickup_requested']),
        shipments(['picked_up','in_transit']),
        shipments(['delivered']).gte('delivered_at',day.start).lt('delivered_at',day.end),
    ]);
    if ([pickup,transit,delivered].some(result=>result.error || result.count === null)) return null;
    return {kind:'courierShipments',day,pendingPickup:pickup.count,onTheWay:transit.count,delivered:delivered.count};
}

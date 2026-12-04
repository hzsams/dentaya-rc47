export type ShipmentStatus = 'created' | 'pickup_requested' | 'picked_up' | 'in_transit' | 'delivered' | 'cancelled';
export type LogisticsMode = 'dispatcher' | 'driver' | 'participant';
export const LOGISTICS_VIEWS = ['home', 'tasks', 'pickups', 'deliveries', 'map', 'history', 'dispatch'] as const;
export type LogisticsView = typeof LOGISTICS_VIEWS[number];

type Task = { status: ShipmentStatus; courier_driver_id: string | null; delivered_at: string | null };

export function logisticsMode(organizationType: string, role: string): LogisticsMode | null {
    if (organizationType === 'clinic' || organizationType === 'laboratory') return 'participant';
    if (organizationType !== 'courier') return null;
    if (role === 'owner' || role === 'admin') return 'dispatcher';
    return role === 'courier' ? 'driver' : null;
}

export function logisticsView(value: string | null, mode: LogisticsMode | null): LogisticsView {
    if (value === 'dispatch') return mode === 'dispatcher' ? value : 'home';
    return LOGISTICS_VIEWS.find(view => view === value) ?? 'home';
}

export function isActiveShipment(status: ShipmentStatus) {
    return status !== 'delivered' && status !== 'cancelled';
}

function isPickup(status: ShipmentStatus) {
    return status === 'created' || status === 'pickup_requested';
}

function deliveredToday(task: Task, now: Date) {
    if (task.status !== 'delivered' || !task.delivered_at) return false;
    const date = new Date(task.delivered_at);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

export function matchesLogisticsView(task: Task, view: LogisticsView, now: Date) {
    switch (view) {
    case 'home': return isActiveShipment(task.status) || deliveredToday(task, now);
    case 'tasks': return isActiveShipment(task.status);
    case 'pickups': return isPickup(task.status);
    case 'deliveries': return task.status === 'picked_up' || task.status === 'in_transit';
    case 'map': return true;
    case 'history': return !isActiveShipment(task.status);
    case 'dispatch': return isPickup(task.status) && task.courier_driver_id === null;
    }
}

export function logisticsCounts(tasks: readonly Task[], now: Date) {
    const counts = {active:0, pickups:0, transit:0, delivered:0, unassigned:0};
    for (const task of tasks) {
        if (isActiveShipment(task.status)) counts.active++;
        if (isPickup(task.status)) {
            counts.pickups++;
            if (!task.courier_driver_id) counts.unassigned++;
        }
        if (task.status === 'in_transit') counts.transit++;
        if (deliveredToday(task, now)) counts.delivered++;
    }
    return counts;
}

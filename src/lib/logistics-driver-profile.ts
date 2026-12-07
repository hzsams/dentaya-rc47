import { supabase } from './supabase';

export const COURIER_VEHICLE_TYPES = ['motorcycle', 'car', 'van', 'bicycle', 'walking', 'truck'] as const;
export type CourierVehicleType = typeof COURIER_VEHICLE_TYPES[number];

export type CourierDriverCandidate = {
    membershipId: string;
    fullName: string | null;
    email: string | null;
};

type DriverCandidateRow = { membership_id: string; full_name: string | null; email: string | null };
type LinkInput = {
    membershipId: string;
    fullName: string;
    vehicleType: CourierVehicleType;
    plate?: string | null;
    driverProfileId?: string | null;
};

export async function listCourierDriverCandidates(organizationId: string, signal?: AbortSignal) {
    const request = supabase.rpc('dentaya_list_courier_driver_candidates', { p_organization_id: organizationId });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    const candidates: CourierDriverCandidate[] | null = data ? (data as DriverCandidateRow[]).map(row => ({
        membershipId: row.membership_id,
        fullName: row.full_name,
        email: row.email,
    })) : null;
    return { data: candidates, error };
}

export async function linkCourierDriverProfile(organizationId: string, input: LinkInput, signal?: AbortSignal) {
    const request = supabase.rpc('dentaya_link_courier_driver_profile', {
        p_organization_id: organizationId,
        p_membership_id: input.membershipId,
        p_full_name: input.fullName,
        p_vehicle_type: input.vehicleType,
        p_plate: input.plate ?? null,
        p_driver_profile_id: input.driverProfileId ?? null,
    });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    return { data: typeof data === 'string' ? data : null, error };
}

export { courierDriverProfileError } from './i18n/logistics-driver-profile';

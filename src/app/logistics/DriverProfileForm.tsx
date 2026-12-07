'use client';

import {useEffect, useState} from 'react';
import {vehicleLabel} from '@/lib/display-labels';
import {useTranslation} from '@/lib/i18n';
import UiNode from '@/lib/i18n/UiNode';
import {logisticsWorkspaceText} from '@/lib/i18n/logistics-workspace';
import {
    COURIER_VEHICLE_TYPES, courierDriverProfileError, linkCourierDriverProfile, listCourierDriverCandidates,
    type CourierDriverCandidate, type CourierVehicleType,
} from '@/lib/logistics-driver-profile';

type Profile = {id:string; full_name:string; vehicle_type:string; plate:string|null};

export default function DriverProfileForm({organizationId, profiles, onLinked}: {
    organizationId:string;
    profiles:Profile[];
    onLinked:() => void;
}) {
    const {t, locale} = useTranslation();
    const copy = logisticsWorkspaceText(locale).profile;
    const [candidates, setCandidates] = useState<CourierDriverCandidate[]|null>(null);
    const [membershipId, setMembershipId] = useState('');
    const [profileId, setProfileId] = useState('');
    const [name, setName] = useState('');
    const [vehicle, setVehicle] = useState<CourierVehicleType>('motorcycle');
    const [plate, setPlate] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [reload, setReload] = useState(0);
    const candidate = candidates?.find(item => item.membershipId === membershipId);
    const profile = profiles.find(item => item.id === profileId);

    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
        listCourierDriverCandidates(organizationId, signal).then(({data,error}) => {
            if (controller.signal.aborted) return;
            setCandidates(data);
            if (error) setFeedback(courierDriverProfileError(error, locale));
        }).catch(error => {
            if (!controller.signal.aborted) setFeedback(courierDriverProfileError(error, locale));
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false);
        });
        return () => controller.abort();
    }, [organizationId, reload, locale]);

    async function submit() {
        if (!candidate || saving || (profileId && !profile)) return;
        setSaving(true);
        setFeedback('');
        try {
            const {data, error} = await linkCourierDriverProfile(organizationId, {
                membershipId: candidate.membershipId,
                fullName: profile?.full_name ?? name.trim(),
                vehicleType: profile && COURIER_VEHICLE_TYPES.includes(profile.vehicle_type as CourierVehicleType)
                    ? profile.vehicle_type as CourierVehicleType : vehicle,
                plate: profile?.plate ?? plate.trim(),
                driverProfileId: profile?.id,
            }, AbortSignal.timeout(12000));
            if (error || !data) {
                setFeedback(courierDriverProfileError(error, locale));
                return;
            }
            setCandidates(items => items?.filter(item => item.membershipId !== membershipId) ?? []);
            setMembershipId('');
            setProfileId('');
            setName('');
            setPlate('');
            setFeedback(copy.saved);
            onLinked();
        } catch (error) {
            setFeedback(courierDriverProfileError(error, locale));
        } finally {
            setSaving(false);
        }
    }

    return <UiNode as="section" className="logistics-profile" aria-label={copy.title} translateChildren={false}>
        <UiNode as="h3">{copy.title}</UiNode>
        {loading ? <UiNode as="p" role="status">{copy.loading}</UiNode> : candidates ? (
            candidates.length === 0 ? <UiNode as="p">{copy.empty}</UiNode> :
                <UiNode as="form" className="logistics-profile-form" onSubmit={event => {event.preventDefault();void submit();}}>
                    <UiNode as="label" className="logistics-field">{copy.account}
                        <UiNode as="select" aria-label={copy.account} required disabled={saving} value={membershipId} onChange={event => {
                            const selected = candidates.find(item => item.membershipId === event.target.value);
                            setMembershipId(event.target.value);
                            setName(selected?.fullName ?? '');
                            setFeedback('');
                        }}>
                            <UiNode as="option" value="">{copy.pickAccount}</UiNode>
                            {candidates.map(item => <UiNode as="option" key={item.membershipId} value={item.membershipId} translateChildren={false}>{item.fullName || item.email || item.membershipId}{item.email && item.fullName ? ` · ${item.email}` : ''}</UiNode>)}
                        </UiNode>
                    </UiNode>
                    {profiles.length > 0 && <UiNode as="label" className="logistics-field">{copy.profile}
                        <UiNode as="select" disabled={saving} value={profileId} onChange={event => setProfileId(event.target.value)}>
                            <UiNode as="option" value="">{copy.create}</UiNode>
                            {profiles.map(item => <UiNode as="option" key={item.id} value={item.id} translateChildren={false}>{item.full_name}</UiNode>)}
                        </UiNode>
                    </UiNode>}
                    {!profile && <>
                        <UiNode as="label" className="logistics-field">{copy.name}<UiNode as="input" required minLength={2} maxLength={120} disabled={saving} value={name} onChange={event => setName(event.target.value)}/></UiNode>
                        <UiNode as="label" className="logistics-field">{copy.vehicle}<UiNode as="select" disabled={saving} value={vehicle} onChange={event => setVehicle(event.target.value as CourierVehicleType)}>
                            {COURIER_VEHICLE_TYPES.map(item => <UiNode as="option" key={item} value={item}>{t(vehicleLabel(item))}</UiNode>)}
                        </UiNode></UiNode>
                        <UiNode as="label" className="logistics-field">{copy.plate}<UiNode as="input" maxLength={20} disabled={saving} value={plate} onChange={event => setPlate(event.target.value)}/></UiNode>
                    </>}
                    <UiNode as="button" className="logistics-primary" type="submit" disabled={saving || !candidate}>{saving ? copy.saving : copy.submit}</UiNode>
                </UiNode>
        ) : <UiNode as="button" type="button" onClick={() => {setLoading(true);setFeedback('');setReload(value => value + 1);}}>{copy.retry}</UiNode>}
        {feedback && <UiNode as="p" role="status" translateChildren={false}>{feedback}</UiNode>}
    </UiNode>;
}

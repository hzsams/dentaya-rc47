"use client";
import { workflowText, type WorkflowMessage } from "@/lib/i18n/workflow-safety";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import {vehicleLabel} from '@/lib/display-labels';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
/* eslint-disable react-hooks/exhaustive-deps */
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter, useSearchParams } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { dentayaError } from "@/lib/dentaya-errors";
import { supabase } from "@/lib/supabase";
import { fetchWithRetry } from "@/lib/retry";
import { reportOperationalEvent } from "@/lib/operational-telemetry";
import { dy, useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { getActiveMembership } from '@/lib/workspace-membership';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { logisticsCounts, logisticsMode, logisticsView, matchesLogisticsView, isActiveShipment, type LogisticsMode, type ShipmentStatus } from './workspace';
import { logisticsWorkspaceText } from '@/lib/i18n/logistics-workspace';
import './workspace.css';
type Org = {
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
};
type Scope = {organization:Org; userId:string; mode:LogisticsMode; driverIds:string[]; role:string};
type Shipment = {
    id: string;
    case_id: string;
    from_org_id: string;
    to_org_id: string;
    courier_org_id: string | null;
    courier_driver_id: string | null;
    courier_name: string | null;
    tracking_code: string | null;
    status: ShipmentStatus;
    pickup_at: string | null;
    delivered_at: string | null;
    created_at: string;
    updated_at: string;
    pickup_label: string | null;
    dropoff_label: string | null;
    pickup_address_text: string | null;
    dropoff_address_text: string | null;
    pickup_lat: number | null;
    pickup_lng: number | null;
    dropoff_lat: number | null;
    dropoff_lng: number | null;
    planned_distance_meters: number | null;
    planned_duration_seconds: number | null;
    remaining_distance_meters: number | null;
    remaining_duration_seconds: number | null;
    route_calculated_at: string | null;
    eta_at: string | null;
    actual_distance_meters: number | null;
    actual_duration_seconds: number | null;
};
type CaseRow = {
    id: string;
    case_number: string;
    status: string;
};
type Driver = {
    id: string;
    full_name: string;
    vehicle_type: string;
    plate: string | null;
    status: string;
};
type Location = {
    latitude: number;
    longitude: number;
    accuracy_m: number | null;
    heading_deg: number | null;
    speed_kmh: number | null;
    recorded_at: string;
};
type MapPoint = {
    latitude: number;
    longitude: number;
    label: string;
    kind: "pickup" | "courier" | "dropoff";
};
type DeliveryProof = {
    id: string;
    recipient_name: string;
    confirmation_code_last4: string | null;
    delivery_note: string | null;
    photo_path: string | null;
    created_at: string;
    created_by: string | null;
};
type ShipmentEvent = {
    id: string;
    event_type: 'created' | 'status_changed' | 'network_changed' | 'driver_changed';
    to_status: ShipmentStatus;
    occurred_at: string;
};
type RouteLeg = {
    distanceMeters: number;
    durationSeconds: number;
    staticDurationSeconds: number | null;
    encodedPolyline: string | null;
};
type RouteResponse = {
    planned: RouteLeg;
    active: RouteLeg | null;
    activeTarget: "pickup" | "dropoff";
    calculatedAt: string;
    etaAt: string | null;
    courierLocationAt: string | null;
};
const FLOW: ShipmentStatus[] = ["created", "pickup_requested", "picked_up", "in_transit", "delivered"];
const STATUS_FILTERS: ShipmentStatus[] = [...FLOW, 'cancelled'];
const ROW_LIMIT = 250;
type SortColumn = 'tracking' | 'status' | 'eta' | 'updated';
const SHIPMENT_SELECT = "id,case_id,from_org_id,to_org_id,courier_org_id,courier_driver_id,courier_name,tracking_code,status,pickup_at,delivered_at,created_at,updated_at,pickup_label,dropoff_label,pickup_address_text,dropoff_address_text,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,planned_distance_meters,planned_duration_seconds,remaining_distance_meters,remaining_duration_seconds,route_calculated_at,eta_at,actual_distance_meters,actual_duration_seconds";
function distanceMeters(a: Pick<Location, "latitude" | "longitude">, b: Pick<Location, "latitude" | "longitude">) {
    const toRad = (value: number) => value * Math.PI / 180;
    const earth = 6371000;
    const dLat = toRad(b.latitude - a.latitude);
    const dLon = toRad(b.longitude - a.longitude);
    const lat1 = toRad(a.latitude);
    const lat2 = toRad(b.latitude);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}
export default function LogisticsPage() {
    return <Suspense fallback={<LoadingExperience title="Lojistik verileri yükleniyor…"/>}><LogisticsWorkspace/></Suspense>;
}

function LogisticsWorkspace() {
    const { t: uiText, intlLocale, locale } = useTranslation();
    useDentayaThemeRuntime();
    const copy = (source: WorkflowMessage, values?: readonly string[]) => workflowText(locale, source, values);
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const workspaceCopy = logisticsWorkspaceText(locale);
    const viewParam = useSearchParams().get('view');
    const [scope, setScope] = useState<Scope | null>(null);
    const org = scope?.organization;
    const view = logisticsView(viewParam, scope?.mode ?? null);
    const [shipments, setShipments] = useState<Shipment[]>([]);
    const [orgMap, setOrgMap] = useState<Map<string, Org>>(new Map());
    const [caseMap, setCaseMap] = useState<Map<string, CaseRow>>(new Map());
    const [drivers, setDrivers] = useState<Driver[]>([]);
    const [preferredId, setPreferredId] = useState("");
    const [location, setLocation] = useState<Location | null>(null);
    const [filter, setFilter] = useState<ShipmentStatus | 'all'>('all');
    const [sort, setSort] = useState<{column:SortColumn; direction:'ascending'|'descending'}>({column:'updated',direction:'descending'});
    const [detailWidth, setDetailWidth] = useState(460);
    const [loadedCount, setLoadedCount] = useState<number | null>(null);
    const [refreshFailed, setRefreshFailed] = useState(false);
    const [search, setSearch] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const [locationBusy, setLocationBusy] = useState(false);
    const [trackingActive, setTrackingActive] = useState(false);
    const [route, setRoute] = useState<RouteResponse | null>(null);
    const [routeBusy, setRouteBusy] = useState(false);
    const [routeError, setRouteError] = useState("");
    const [proof, setProof] = useState<DeliveryProof | null>(null);
    const [shipmentEvents, setShipmentEvents] = useState<ShipmentEvent[] | null>(null);
    const [participantNote, setParticipantNote] = useState<string | null>(null);
    const [proofPhotoUrl, setProofPhotoUrl] = useState("");
    const [deliveryFormOpen, setDeliveryFormOpen] = useState(false);
    const [recipientName, setRecipientName] = useState("");
    const [confirmationCode, setConfirmationCode] = useState("");
    const [deliveryNote, setDeliveryNote] = useState("");
    const [deliveryPhoto, setDeliveryPhoto] = useState<File | null>(null);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const operationLock = useRef(false);
    const scopeRef = useRef<Scope | null>(null);
    const listSequence = useRef(0);
    const selectedShipmentRef = useRef("");
    const selectionSequence = useRef(0);
    const routeSequence = useRef(0);
    const locationWatch = useRef<number | null>(null);
    const lastLocationSentAt = useRef(0);
    const draftDirty = deliveryFormOpen && Boolean(recipientName || confirmationCode || deliveryNote || deliveryPhoto);
    useUnsavedChanges(draftDirty || busy, locale);
    const filtered = useMemo(() => {
        const query = search.trim().toLocaleLowerCase(intlLocale());
        const now = new Date(nowMs);
        return shipments.filter(shipment =>
            matchesLogisticsView(shipment, view, now) && (filter === 'all' || shipment.status === filter)
            && (!query || [shipment.tracking_code, shortId(shipment.id), caseMap.get(shipment.case_id)?.case_number]
                .some(text => text?.toLocaleLowerCase(intlLocale()).includes(query)))
        ).sort((a, b) => {
            const key = (shipment: Shipment) => sort.column === 'tracking' ? shipment.tracking_code || shortId(shipment.id)
                : sort.column === 'status' ? String(STATUS_FILTERS.indexOf(shipment.status))
                : sort.column === 'eta' ? shipment.eta_at : shipment.updated_at;
            const aKey = key(a), bKey = key(b);
            if (aKey == null || bKey == null) return Number(aKey == null) - Number(bKey == null);
            return aKey.localeCompare(bKey, intlLocale()) * (sort.direction === 'ascending' ? 1 : -1);
        });
    }, [shipments, view, filter, search, caseMap, sort, intlLocale, nowMs]);
    const selected = filtered.find(shipment => shipment.id === preferredId) ?? filtered[0] ?? null;
    const selectedId = selected?.id ?? '';
    const canOperate = Boolean(scope && scope.mode !== 'participant' && selected?.courier_org_id === org?.id
        && (scope.mode === 'dispatcher' || scope.driverIds.includes(selected.courier_driver_id ?? '')));
    const canShareLocation = Boolean(canOperate && scope?.mode === 'driver' && selected?.courier_driver_id
        && selected.status !== 'created' && isActiveShipment(selected.status));
    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
        return () => window.clearInterval(timer);
    }, []);
    useEffect(() => {
        let active = true;
        let shipmentChannel: RealtimeChannel | null = null;
        const {data:sessionChange} = supabase.auth.onAuthStateChange((_event, session) => {
            if (scopeRef.current && scopeRef.current.userId !== session?.user.id) {
                active = false;
                scopeRef.current = null;
                setScope(null);
                setShipments([]);
                setDrivers([]);
                setOrgMap(new Map());
                setCaseMap(new Map());
                router.replace('/workspace');
            }
        });
        async function init() {
            const { data: auth } = await supabase.auth.getSession();
            if (!active) return;
            const user = auth.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: membership, error: membershipError } = await getActiveMembership(user.id);
            if (!active) return;
            if (!membership) {
                setNotice(membershipError ? dentayaError(membershipError) : 'Aktif kurum bulunamadı.');
                setLoading(false);
                return;
            }
            const { data: orgData } = await supabase.from("organizations").select("id,name,org_type").eq("id", membership.organization_id).maybeSingle();
            if (!active) return;
            if (!orgData) {
                setNotice("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            const current = orgData as Org;
            const mode = logisticsMode(current.org_type, membership.role);
            if (!mode) { setLoading(false); return; }
            const availableDrivers = await loadDrivers(current.id, user.id, mode);
            if (!active) return;
            const currentScope = {organization:current,userId:user.id,mode,driverIds:availableDrivers.map(driver => driver.id),role:membership.role};
            scopeRef.current = currentScope;
            setScope(currentScope);
            setDrivers(availableDrivers);
            await loadShipments(currentScope);
            if (!active) return;
            shipmentChannel = supabase.channel(`logistics-${current.id}`)
                .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => void loadShipments(currentScope))
                .subscribe();
            setLoading(false);
        }
        void init().catch(error => {
            if (active) { setNotice(dentayaError(error)); setLoading(false); }
        });
        return () => {
            active = false;
            scopeRef.current = null;
            sessionChange.subscription.unsubscribe();
            if (shipmentChannel)
                void supabase.removeChannel(shipmentChannel);
        };
    }, [router]);
    useLayoutEffect(() => {
        selectedShipmentRef.current = selectedId;
        selectionSequence.current += 1;
        routeSequence.current += 1;
        if (locationWatch.current !== null && typeof navigator !== "undefined") {
            navigator.geolocation.clearWatch(locationWatch.current);
            locationWatch.current = null;
        }
        setTrackingActive(false);
        setLocationBusy(false);
        lastLocationSentAt.current=0;
        setRouteBusy(false);
        setLocation(null);
        setRoute(null);
        setRouteError("");
        setProof(null);
        setShipmentEvents(null);
        setParticipantNote(null);
        setProofPhotoUrl("");
        setDeliveryFormOpen(false);
        setRecipientName("");
        setConfirmationCode("");
        setDeliveryNote("");
        setDeliveryPhoto(null);
    }, [selectedId]);
    useEffect(() => {
        if (!selectedId) return;
        let channel: RealtimeChannel | null = null;
        let active = true;
        async function run() {
            await Promise.all([loadLocation(selectedId), loadDeliveryProof(selectedId), loadShipmentEvents(selectedId), loadParticipantNote(selectedId)]);
            if (!active) return;
            channel = supabase.channel(`shipment-location-${selectedId}`)
                .on("postgres_changes", { event: "INSERT", schema: "public", table: "courier_locations", filter: `shipment_id=eq.${selectedId}` }, payload => {
                if (active) setLocation(payload.new as Location);
            }).subscribe();
        }
        void run();
        return () => {
            active = false;
            if (channel)
                void supabase.removeChannel(channel);
        };
    }, [selectedId]);
    useEffect(() => {
        if (!trackingActive || !selectedId)
            return;
        const timer = window.setInterval(() => void loadRoute(selectedId, false), 90000);
        return () => window.clearInterval(timer);
    }, [trackingActive, selectedId]);
    async function loadShipments(currentScope = scopeRef.current) {
        if (!currentScope || currentScope !== scopeRef.current) return;
        const sequence = ++listSequence.current;
        const isCurrent = () => currentScope === scopeRef.current && sequence === listSequence.current;
        const organizationId = currentScope.organization.id;
        if (currentScope.mode === 'driver' && !currentScope.driverIds.length) {
            setLoadedCount(0);
            return;
        }
        let query = supabase.from('shipments').select(SHIPMENT_SELECT, {count:'exact'});
        if (currentScope.mode === 'participant') query = query.or(`from_org_id.eq.${organizationId},to_org_id.eq.${organizationId}`);
        else query = query.eq('courier_org_id', organizationId);
        if (currentScope.mode === 'driver') query = query.in('courier_driver_id', currentScope.driverIds);
        const { data, error, count } = await query.order('updated_at', {ascending:false}).limit(ROW_LIMIT);
        if (!isCurrent()) return;
        if (error) {
            setNotice(dentayaError(error));
            setRefreshFailed(true);
            return;
        }
        const rows = (data ?? []) as Shipment[];
        const orgIds = [...new Set(rows.flatMap(x => [x.from_org_id, x.to_org_id, x.courier_org_id].filter(Boolean) as string[]))];
        const caseIds = currentScope.mode === 'participant' ? [...new Set(rows.map(x => x.case_id))] : [];
        const [organizations, cases] = await Promise.all([
            orgIds.length ? supabase.from('organizations').select('id,name,org_type').in('id', orgIds) : {data:[]},
            caseIds.length ? supabase.from('cases').select('id,case_number,status').in('id', caseIds) : {data:[]},
        ]);
        if (!isCurrent()) return;
        setShipments(rows);
        setLoadedCount(count ?? rows.length);
        setRefreshFailed(false);
        setOrgMap(new Map(((organizations.data ?? []) as Org[]).map(item => [item.id, item])));
        setCaseMap(new Map(((cases.data ?? []) as CaseRow[]).map(item => [item.id, item])));
    }
    async function loadDrivers(orgId: string, userId: string, mode: LogisticsMode) {
        if (mode === 'participant') return [];
        let query = supabase.from('courier_drivers').select('id,full_name,vehicle_type,plate,status').eq('organization_id', orgId);
        if (mode === 'driver') query = query.eq('user_id', userId);
        const { data, error } = await query.order('full_name').limit(100);
        if (error) throw error;
        return (data ?? []) as Driver[];
    }
    async function loadLocation(shipmentId: string) {
        const sequence = selectionSequence.current;
        const owner = scopeRef.current;
        const { data } = await supabase.from("courier_locations").select("latitude,longitude,accuracy_m,heading_deg,speed_kmh,recorded_at").eq("shipment_id", shipmentId).order("recorded_at", { ascending: false }).limit(1).maybeSingle();
        if (owner && scopeRef.current === owner && selectedShipmentRef.current === shipmentId && sequence === selectionSequence.current) setLocation((data as Location | null) ?? null);
    }
    async function loadDeliveryProof(shipmentId: string) {
        const sequence = selectionSequence.current;
        const owner = scopeRef.current;
        const isCurrent = () => owner && scopeRef.current === owner && selectedShipmentRef.current === shipmentId && sequence === selectionSequence.current;
        const { data } = await supabase.from("shipment_delivery_proofs")
            .select("id,recipient_name,confirmation_code_last4,delivery_note,photo_path,created_at,created_by")
            .eq("shipment_id", shipmentId).maybeSingle();
        if (!isCurrent()) return;
        const next = (data as DeliveryProof | null) ?? null;
        setProof(next);
        setProofPhotoUrl("");
        if (next?.photo_path) {
            const { data: signed } = await supabase.storage.from("dentaya-files").createSignedUrl(next.photo_path, 600);
            if (signed?.signedUrl && isCurrent())
                setProofPhotoUrl(signed.signedUrl);
        }
    }
    async function loadShipmentEvents(shipmentId: string) {
        const sequence = selectionSequence.current;
        const owner = scopeRef.current;
        const {data, error} = await supabase.from('shipment_events').select('id,event_type,to_status,occurred_at')
            .eq('shipment_id', shipmentId).order('occurred_at', {ascending:false}).limit(30);
        if (!error && owner && scopeRef.current === owner && selectedShipmentRef.current === shipmentId && sequence === selectionSequence.current) {
            setShipmentEvents((data ?? []) as ShipmentEvent[]);
        }
    }
    async function loadParticipantNote(shipmentId: string) {
        const owner = scopeRef.current;
        if (owner?.mode !== 'participant') return;
        const sequence = selectionSequence.current;
        const {data, error} = await supabase.rpc('dentaya_shipment_participant_note', {p_shipment_id:shipmentId});
        if (!error && scopeRef.current === owner && selectedShipmentRef.current === shipmentId && sequence === selectionSequence.current) {
            setParticipantNote(typeof data === 'string' ? data : null);
        }
    }
    async function loadRoute(shipmentId: string, announce = true) {
        const owner = scopeRef.current;
        const sequence = ++routeSequence.current;
        const isCurrent = () => owner && scopeRef.current === owner && selectedShipmentRef.current === shipmentId && sequence === routeSequence.current;
        const target = shipments.find(item => item.id === shipmentId);
        if (!target || target.pickup_lat == null || target.pickup_lng == null || target.dropoff_lat == null || target.dropoff_lng == null) {
            setRouteError("Rota için klinik ve laboratuvar koordinatları gerekli.");
            return;
        }
        setRouteBusy(true);
        if (announce)
            setRouteError("");
        try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) {
            if (isCurrent()) setRouteError("Oturum doğrulaması bulunamadı.");
            return;
        }
            const response = await fetchWithRetry("/api/maps/route", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ shipmentId }),
            }, { attempts: 3 });
            const payload = (await response.json()) as RouteResponse & {
                error?: string;
            };
            if (!response.ok)
                throw new Error(payload.error || "Rota hesaplanamadı.");
            if (!isCurrent()) return;
            setRoute(payload);
            setRouteError("");
            if (announce)
                setNotice("Google Routes ile trafik duyarlı rota yenilendi.");
        }
        catch (error) {
            const message = error instanceof Error ? error.message : "Rota hesaplanamadı.";
            if (isCurrent()) setRouteError(message);
            void reportOperationalEvent({
                eventType: "route_refresh_failed",
                severity: "warning",
                source: "api",
                message,
                route: "/logistics",
                details: { shipmentId },
            });
        }
        finally {
            if (isCurrent()) setRouteBusy(false);
        }
    }
    async function persistLocation(position: GeolocationPosition, announce = true) {
        const sequence = selectionSequence.current;
        const isCurrent = () => scope && scopeRef.current === scope && selectedShipmentRef.current === selectedId && sequence === selectionSequence.current;
        if (!isCurrent() || !canShareLocation || !selected || !scope)
            return false;
        const next: Location = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy_m: position.coords.accuracy || null,
            heading_deg: position.coords.heading == null ? null : position.coords.heading,
            speed_kmh: position.coords.speed == null ? null : position.coords.speed * 3.6,
            recorded_at: new Date().toISOString(),
        };
        if (!announce && location) {
            const ageMs = Date.now() - new Date(location.recorded_at).getTime();
            const moved = distanceMeters(location, next);
            if (Number.isFinite(ageMs) && ageMs < 60000 && moved < 8) {
                return true;
            }
        }
        const { error } = await supabase.from("courier_locations").insert({
            shipment_id: selectedId,
            courier_org_id: scope.organization.id,
            courier_driver_id: selected.courier_driver_id,
            latitude: next.latitude,
            longitude: next.longitude,
            accuracy_m: next.accuracy_m,
            heading_deg: next.heading_deg,
            speed_kmh: next.speed_kmh,
            recorded_at: next.recorded_at,
            created_by: scope.userId,
        });
        if (!isCurrent()) return false;
        if (error) {
            setNotice(dentayaError(error, "Konum gönderilemedi."));
            void reportOperationalEvent({
                eventType: "courier_location_failed",
                severity: "warning",
                source: "client",
                message: dentayaError(error, "Konum gönderilemedi."),
                route: "/logistics",
                details: { shipmentId: selectedId },
            });
            return false;
        }
        setLocation(next);
        if (announce)
            setNotice("Konum gönderiye işlendi.");
        return true;
    }
    function locationPreflight() {
        if (!canShareLocation || scopeRef.current !== scope) {
            setNotice("Konum paylaşımı yalnızca seçili kurye gönderisinde kullanılabilir.");
            return false;
        }
        if (!navigator.geolocation) {
            setNotice("Bu cihaz konum bilgisini desteklemiyor.");
            return false;
        }
        return true;
    }
    function shareCurrentLocation() {
        if (!locationPreflight())
            return;
        setLocationBusy(true);
        setNotice("");
        const sequence = selectionSequence.current;
        navigator.geolocation.getCurrentPosition(async position => {
            if (sequence !== selectionSequence.current) return;
            await persistLocation(position);
            if (sequence === selectionSequence.current) setLocationBusy(false);
        }, error => {
            if (sequence !== selectionSequence.current) return;
            setLocationBusy(false);
            setNotice(error.code === 1 ? "Konum izni verilmedi." : "Konum alınamadı. Lütfen tekrar deneyin.");
        }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 });
    }
    function toggleLiveTracking() {
        if (trackingActive) {
            if (locationWatch.current !== null)
                navigator.geolocation.clearWatch(locationWatch.current);
            locationWatch.current = null;
            setTrackingActive(false);
            setNotice("Canlı konum takibi durduruldu.");
            return;
        }
        if (!locationPreflight())
            return;
        setTrackingActive(true);
        setNotice("Canlı konum takibi başladı. Son konum yaklaşık 15 saniyede bir işlenir.");
        locationWatch.current = navigator.geolocation.watchPosition(position => {
            const now = Date.now();
            if (now - lastLocationSentAt.current < 15000)
                return;
            lastLocationSentAt.current = now;
            void persistLocation(position, false);
        }, error => {
            if (locationWatch.current !== null)
                navigator.geolocation.clearWatch(locationWatch.current);
            locationWatch.current = null;
            setTrackingActive(false);
            setNotice(error.code === 1 ? "Konum izni verilmedi; canlı takip durduruldu." : "Konum alınamadı; canlı takip durduruldu.");
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
    }
    useEffect(() => () => {
        if (locationWatch.current !== null && typeof navigator !== "undefined")
            navigator.geolocation.clearWatch(locationWatch.current);
    }, []);
    useEffect(() => {
        if (canShareLocation || locationWatch.current === null) return;
        navigator.geolocation.clearWatch(locationWatch.current);
        locationWatch.current = null;
        setTrackingActive(false);
    }, [canShareLocation]);
    useEffect(() => {
        function recover() {
            if (org) {
                void loadShipments();
                if (selectedId) {
                    void loadLocation(selectedId);
                }
            }
        }
        window.addEventListener("dentaya-network-restored", recover);
        return () => window.removeEventListener("dentaya-network-restored", recover);
    }, [org, selectedId]);
    async function updateShipment(patch: Partial<Pick<Shipment, "status" | "courier_driver_id">>) {
        if (!selected || !org || !canOperate || scopeRef.current !== scope || operationLock.current) return;
        if (!navigator.onLine) { setNotice("İnternet bağlantısı yok. Kurye durumunu değiştirmeden önce bağlantının gelmesini bekle."); return; }
        const shipment = selected;
        operationLock.current = true;
        setBusy(true);
        setNotice("");
        try {
            let query = supabase.from("shipments").update(patch)
                .eq("id", shipment.id).eq("courier_org_id", org.id).eq("status", shipment.status);
            query = shipment.courier_driver_id ? query.eq("courier_driver_id", shipment.courier_driver_id) : query.is("courier_driver_id", null);
            const { data, error } = await query.select("id");
            if (scopeRef.current !== scope) return;
            if (error) throw error;
            if (!data?.length) { setNotice(copy("Gönderi başka bir oturumda değiştirildi veya işlem yetkiniz yok. Güncel gönderileri yeniden yükleyin.")); await loadShipments(); return; }
            await Promise.all([loadShipments(), loadShipmentEvents(shipment.id)]);
        } catch (error) {
            const message = dentayaError(error, "Gönderi güncellenemedi.");
            if (scopeRef.current === scope) setNotice(message);
            void reportOperationalEvent({ eventType: "shipment_update_failed", severity: "error", source: "client", message, route: "/logistics", details: { shipmentId: shipment.id, status: patch.status ?? null } });
        } finally { setBusy(false); operationLock.current = false; }
    }
    function setStatus(next: ShipmentStatus) {
        if (!canOperate || !selected || nextShipmentStatus(selected.status) !== next || operationLock.current) return;
        if (next === 'picked_up' && !selected.courier_driver_id) return;
        if (next === "delivered") {
            setDeliveryFormOpen(true);
            return;
        }
        void updateShipment({status:next});
    }
    async function assignDriver(id: string) {
        const d = drivers.find(x => x.id === id);
        if (scope?.mode !== 'dispatcher' || !selected || !['created','pickup_requested'].includes(selected.status)
            || (id && (!d || !['available','assigned'].includes(d.status)))) return;
        await updateShipment({courier_driver_id:id || null});
    }
    async function completeDelivery() {
        if (!selected || !canOperate || scopeRef.current !== scope || selected.status !== 'in_transit' || !selected.courier_driver_id || operationLock.current) return;
        if (!navigator.onLine) { setNotice(copy("Teslimat kaydı için bağlantı gerekli. Teslimat bilgileri bu ekranda korunuyor.")); return; }
        const recipient = recipientName.trim();
        if (recipient.length < 2 || recipient.length > 160) {
            setNotice(copy("Teslim alan kişinin adı 2 ile 160 karakter arasında olmalı."));
            return;
        }
        if (deliveryNote.trim().length > 2000 || confirmationCode.trim().length > 12) { setNotice(copy("Teslimat notu en fazla 2000, onay kodu en fazla 12 karakter olabilir.")); return; }
        if (deliveryPhoto && deliveryPhoto.size > 8 * 1024 * 1024) {
            setNotice("Teslimat fotoğrafı en fazla 8 MB olabilir.");
            return;
        }
        if (deliveryPhoto && !['image/jpeg', 'image/png'].includes(deliveryPhoto.type)) {
            setNotice("Teslimat fotoğrafı JPG veya PNG olmalı.");
            return;
        }
        operationLock.current = true;
        setBusy(true);
        setNotice("");
        let uploadedPath: string | null = null;
        let committed = false;
        try {
            if (deliveryPhoto) {
                const cleanName = deliveryPhoto.name.replace(/[^A-Za-z0-9._-]/g, "-").slice(-120) || "proof.jpg";
                uploadedPath = `shipments/${selected.id}/proof/${crypto.randomUUID()}-${cleanName}`;
                const { error: uploadError } = await supabase.storage.from("dentaya-files").upload(uploadedPath, deliveryPhoto, { contentType: deliveryPhoto.type, upsert: false });
                if (uploadError)
                    throw uploadError;
            }
            const { error } = await supabase.rpc("dentaya_complete_delivery", {
                p_shipment_id: selected.id,
                p_recipient_name: recipient,
                p_confirmation_code: confirmationCode.trim() || null,
                p_delivery_note: deliveryNote.trim() || null,
                p_photo_path: uploadedPath,
            });
            if (error)
                throw error;
            committed = true;
            if (scopeRef.current !== scope) return;
            setNotice("Teslimat tamamlandı ve teslimat kanıtı kaydedildi.");
            setDeliveryFormOpen(false);
            setRecipientName("");
            setConfirmationCode("");
            setDeliveryNote("");
            setDeliveryPhoto(null);
            await Promise.all([loadShipments(), loadDeliveryProof(selected.id), loadShipmentEvents(selected.id)]);
        }
        catch (error) {
            if (uploadedPath && !committed)
                await supabase.storage.from("dentaya-files").remove([uploadedPath]);
            const message = dentayaError(error, "Teslimat tamamlanamadı.");
            setNotice(message);
            void reportOperationalEvent({
                eventType: "delivery_completion_failed",
                severity: "critical",
                source: "client",
                message,
                route: "/logistics",
                details: { shipmentId: selected.id, hadPhoto: Boolean(deliveryPhoto) },
            });
        }
        finally {
            setBusy(false);
            operationLock.current = false;
        }
    }
    const counts = logisticsCounts(shipments, new Date(nowMs));
    const nextStatus = selected ? nextShipmentStatus(selected.status) : null;
    const nextActionBlockedByDriver = Boolean(selected && nextStatus === 'picked_up' && !selected.courier_driver_id);
    const selectedMapPoints = selected ? buildMapPoints(selected, location, orgMap) : [];
    const locationAgeMs = location ? Math.max(0, nowMs - new Date(location.recorded_at).getTime()) : null;
    const freshLocation = locationAgeMs != null && locationAgeMs <= 120000;
    const visibleEta = isActiveShipment(selected?.status ?? 'cancelled') && freshLocation ? route ? route.etaAt : selected?.eta_at : null;
    const freshness = locationAgeMs == null ? workspaceCopy.missing : locationAgeMs <= 120000 ? workspaceCopy.recent : locationAgeMs <= 600000 ? workspaceCopy.delayed : workspaceCopy.old;
    const navigationHref = selected && isActiveShipment(selected.status) ? buildNavigationHref(selected, locationAgeMs != null && locationAgeMs <= 120000 ? location : null) : null;
    const mayAssignNetwork = scope?.mode === 'participant' && selected && ['created','pickup_requested'].includes(selected.status)
        && (org?.org_type === 'clinic' ? ['owner','admin','dentist','assistant'].includes(scope.role) : ['owner','admin','technician'].includes(scope.role))
        && caseMap.has(selected.case_id);
    const displayMode = scope?.mode === 'dispatcher' ? workspaceCopy.dispatchTitle : scope?.mode === 'driver' ? workspaceCopy.driverTitle : workspaceCopy.participantTitle;
    function chooseSort(column: SortColumn) {
        setSort(before => ({column,direction:before.column === column && before.direction === 'ascending' ? 'descending' : 'ascending'}));
    }
    function closeProofForm() {
        if (!operationLock.current && (!draftDirty || window.confirm(copy('Kaydedilmemiş değişiklikler var. Bu ekrandan ayrılmak istiyor musunuz?')))) {
            setDeliveryFormOpen(false);
            setRecipientName('');setConfirmationCode('');setDeliveryNote('');setDeliveryPhoto(null);
        }
    }
    if (loading) return <LoadingExperience title="Lojistik verileri yükleniyor…"/>;
    return <UiNode as="main" className="logistics-page" translateChildren={false}>
      <UiNode as="header" className="logistics-header" translateChildren={false}>
        <UiNode as="div" translateChildren={false}><UiNode as="h1">{workspaceCopy.title}</UiNode>{scope && <UiNode as="p"><UserText>{org?.name}</UserText> · {displayMode}</UiNode>}</UiNode>
        {scope && <UiNode as="button" type="button" disabled={busy || deliveryFormOpen} onClick={() => {setNotice('');void loadShipments();}}>{workspaceCopy.refresh}</UiNode>}
      </UiNode>
      {notice && <UiNode as="div" role="status" className="logistics-notice"><UserText>{notice}</UserText></UiNode>}
      {!scope ? <UiNode as="p" className="logistics-notice">{workspaceCopy.denied}</UiNode> : <>
        {scope.mode === 'participant' && <UiNode as="nav" className="logistics-tabs" aria-label={workspaceCopy.title} translateChildren={false}>
          {(['home','map','history'] as const).map(item => <Link key={item} href={item === 'home' ? '/logistics' : `/logistics?view=${item}`} aria-current={item === view ? 'page' : undefined} translateChildren={false}>{workspaceCopy.views[item]}</Link>)}
        </UiNode>}
        {scope.mode === 'driver' && !scope.driverIds.length && <UiNode as="p" className="logistics-notice">{workspaceCopy.unlinked}</UiNode>}
        {loadedCount === null ? <UiNode as="p" className="logistics-notice">{workspaceCopy.unavailable}</UiNode> : <>
          <UiNode as="section" className="logistics-stats" translateChildren={false}>
            {(['active','pickups','transit','delivered','unassigned'] as const).filter(key => key !== 'unassigned' || scope.mode === 'dispatcher').map(key =>
                <UiNode key={key} as="div" data-logistics-stat={key} translateChildren={false}><UiNode as="span">{workspaceCopy[key]}</UiNode><UiNode as="strong">{counts[key].toLocaleString(intlLocale())}</UiNode></UiNode>)}
          </UiNode>
          {refreshFailed && <UiNode as="p" className="logistics-notice">{workspaceCopy.stale}</UiNode>}
          {loadedCount > shipments.length && <UiNode as="p" className="logistics-notice">{workspaceCopy.shownSubset(shipments.length,loadedCount)}</UiNode>}
          <UiNode as="section" className="logistics-shell" style={{'--logistics-detail-width':`${detailWidth}px`} as CSSProperties} translateChildren={false}>
            <UiNode as="section" className="logistics-queue" translateChildren={false}>
              <UiNode as="div" className="logistics-section-head" translateChildren={false}><UiNode as="h2">{view === 'home' ? workspaceCopy.homeTasks : workspaceCopy.tasks}</UiNode><UiNode as="span">{workspaceCopy.records} · {filtered.length.toLocaleString(intlLocale())}</UiNode></UiNode>
              <UiNode as="div" className="logistics-filters" translateChildren={false}>
                <UiNode as="label" translateChildren={false}>{workspaceCopy.search}<UiNode as="input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={workspaceCopy.searchPlaceholder} disabled={busy || deliveryFormOpen}/></UiNode>
                <UiNode as="label" translateChildren={false}>{workspaceCopy.status}<UiNode as="select" value={filter} onChange={event => setFilter(event.target.value as ShipmentStatus | 'all')} disabled={busy || deliveryFormOpen}><UiNode as="option" value="all">{workspaceCopy.allStatuses}</UiNode>{STATUS_FILTERS.map(status => <UiNode as="option" key={status} value={status}>{uiText(statusLabel(status))}</UiNode>)}</UiNode></UiNode>
              </UiNode>
              <UiNode as="div" className="logistics-table-scroll" translateChildren={false}>
                <UiNode as="table" className="logistics-table" translateChildren={false}>
                  <UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}>
                    <UiNode as="th" scope="col" aria-sort={sort.column === 'tracking' ? sort.direction : 'none'}><UiNode as="button" type="button" onClick={() => chooseSort('tracking')}>{workspaceCopy.tracking}</UiNode></UiNode>
                    {scope.mode === 'participant' && <UiNode as="th" scope="col">{workspaceCopy.caseNumber}</UiNode>}
                    {(['status','eta','updated'] as const).map(column => <UiNode as="th" key={column} scope="col" aria-sort={sort.column === column ? sort.direction : 'none'}><UiNode as="button" type="button" onClick={() => chooseSort(column)}>{workspaceCopy[column]}</UiNode></UiNode>)}
                  </UiNode></UiNode>
                  <UiNode as="tbody" translateChildren={false}>{filtered.map(shipment => <UiNode as="tr" key={shipment.id} data-selected={shipment.id === selectedId} translateChildren={false}>
                    <UiNode as="th" scope="row"><UiNode as="button" type="button" aria-pressed={shipment.id === selectedId} disabled={busy || deliveryFormOpen} onClick={() => setPreferredId(shipment.id)}><UserText>{shipment.tracking_code || shortId(shipment.id)}</UserText></UiNode></UiNode>
                    {scope.mode === 'participant' && <UiNode as="td"><UserText>{caseMap.get(shipment.case_id)?.case_number ?? '—'}</UserText></UiNode>}
                    <UiNode as="td"><Status value={shipment.status}/></UiNode>
                    <UiNode as="td">{shipment.id === selectedId && visibleEta ? fmtTime(visibleEta,intlLocale()) : '—'}</UiNode>
                    <UiNode as="td">{fmt(shipment.updated_at,intlLocale())}</UiNode>
                  </UiNode>)}</UiNode>
                </UiNode>
              </UiNode>
              {!filtered.length && <UiNode as="p" className="logistics-empty">{workspaceCopy.empty}</UiNode>}
            </UiNode>

            <UiNode as="section" className="logistics-detail" aria-label={workspaceCopy.details} translateChildren={false}>
              <UiNode as="label" className="logistics-detail-width" translateChildren={false}>{workspaceCopy.detailWidth}<UiNode as="input" type="range" min={360} max={760} value={detailWidth} onChange={event => setDetailWidth(Number(event.target.value))}/></UiNode>
        {selected ? <>
          <UiNode as="div" className="logistics-section-head" translateChildren={false}>
            <UiNode as="h2"><UserText>{selected.tracking_code || shortId(selected.id)}</UserText></UiNode>
            <Status value={selected.status} large/>
          </UiNode>



          {mayAssignNetwork && <Link href={`/cases/${selected.case_id}`} className="logistics-case-link" translateChildren={false}>{workspaceCopy.openCase}</Link>}
          {canOperate && isActiveShipment(selected.status) && <UiNode as="section" style={ui.operatorPanel}>
            <UiNode as="div"><UiNode as="p" style={ui.eyebrow}>KURYE KONTROLÜ</UiNode><UiNode as="h3" style={ui.operatorTitle}>Operasyon aksiyonları</UiNode></UiNode>
            {scope.mode === 'dispatcher' && <UiNode as="label" style={ui.field}><UiNode as="span">Sürücü</UiNode><UiNode as="select" value={selected.courier_driver_id ?? ""} onChange={e => void assignDriver(e.target.value)} disabled={busy || !["created", "pickup_requested"].includes(selected.status)} style={ui.select}><UiNode as="option" value="">Sürücü seç</UiNode>{drivers.filter(d => ['available','assigned'].includes(d.status) || d.id === selected.courier_driver_id).map(d => <UiNode as="option" key={d.id} value={d.id} disabled={!['available','assigned'].includes(d.status)}><UserText>{d.full_name}</UserText> · {vehicleLabel(d.vehicle_type)} {d.plate ? <UiMessage source="· {0}" values={[d.plate]} userValues={[0]}/> : ""}</UiNode>)}</UiNode></UiNode>}
            <UiNode as="div" className="action-row" style={ui.actionRow}>
              {nextStatus && <UiNode as="button" type="button" disabled={busy || nextActionBlockedByDriver} onClick={() => setStatus(nextStatus)} style={ui.primaryButton}>{nextActionBlockedByDriver ? "Önce sürücü seç" : nextStatusLabel(nextStatus)}</UiNode>}
              {canShareLocation && <><UiNode as="button" type="button" disabled={busy || locationBusy || trackingActive} onClick={shareCurrentLocation} style={ui.secondaryButton}>{locationBusy ? "Konum alınıyor…" : "Konumumu paylaş"}</UiNode><UiNode as="button" type="button" disabled={busy || locationBusy} onClick={toggleLiveTracking} style={ui.secondaryButton}>{trackingActive ? "Canlı takibi durdur" : "Canlı takibi başlat"}</UiNode></>}
              {navigationHref && <UiNode as="a" href={navigationHref} target="_blank" rel="noreferrer" style={ui.navigationLink}>Google Maps navigasyon ↗</UiNode>}
              <UiNode as="button" type="button" disabled={routeBusy} onClick={() => void loadRoute(selected.id, true)} style={ui.secondaryButton}>{routeBusy ? "Rota hesaplanıyor…" : "ETA / rotayı yenile"}</UiNode>
            </UiNode>
          </UiNode>}

          {canOperate && selected.status === "in_transit" && deliveryFormOpen && <UiNode as="section" style={ui.proofForm}>
            <UiNode as="div"><UiNode as="p" style={ui.eyebrow}>TESLİMAT KANITI</UiNode><UiNode as="h3" style={ui.operatorTitle}>Teslimatı kapat</UiNode><UiNode as="p" style={ui.formHint}>Teslim alan kişi zorunlu. Kod, fotoğraf ve not opsiyoneldir.</UiNode></UiNode>
            <UiNode as="div" style={ui.formGrid}>
              <UiNode as="label" style={ui.field}><UiNode as="span">Teslim alan kişi *</UiNode><UiNode as="input" style={ui.searchInput} value={recipientName} onChange={e => setRecipientName(e.target.value)} maxLength={160} placeholder="Ad Soyad / Resepsiyon"/></UiNode>
              <UiNode as="label" style={ui.field}><UiNode as="span">Teslim kodu / PIN</UiNode><UiNode as="input" style={ui.searchInput} value={confirmationCode} onChange={e => setConfirmationCode(e.target.value)} maxLength={12} inputMode="numeric" placeholder="Opsiyonel"/></UiNode>
            </UiNode>
            <UiNode as="label" style={ui.field}><UiNode as="span">Kurye notu</UiNode><UiNode as="textarea" style={ui.textarea} value={deliveryNote} onChange={e => setDeliveryNote(e.target.value)} maxLength={2000} placeholder="Teslimatla ilgili not…"/></UiNode>
            <UiNode as="label" style={ui.fileField}><UiNode as="span">Fotoğraf kanıtı (JPG/PNG, max 8 MB)</UiNode><UiNode as="input" type="file" accept="image/jpeg,image/png" onChange={e => setDeliveryPhoto(e.target.files?.[0] ?? null)}/>{deliveryPhoto && <UiNode as="small">{deliveryPhoto.name} · {(deliveryPhoto.size / 1024 / 1024).toFixed(1)} MB</UiNode>}</UiNode>
            <UiNode as="div" className="action-row" style={ui.actionRow}><UiNode as="button" type="button" disabled={busy} onClick={() => void completeDelivery()} style={ui.primaryButton}>{busy ? uiText("Kaydediliyor…") : "Teslimatı kanıtla ve tamamla"}</UiNode><UiNode as="button" type="button" disabled={busy} onClick={closeProofForm} style={ui.secondaryButton}>Vazgeç</UiNode></UiNode>
          </UiNode>}

          <UiNode as="div" className="route-metrics" style={ui.routeMetrics}>
            <MetricCard label="PLANLANAN LAB → KLİNİK" value={route ? formatDistance(route.planned.distanceMeters) : formatDistance(selected.planned_distance_meters)} detail={route ? formatDuration(route.planned.durationSeconds) : formatDuration(selected.planned_duration_seconds)}/>
            <MetricCard label={route?.activeTarget === "pickup" ? "KURYE → ALIM" : "KALAN ROTA"} value={formatDistance(freshLocation ? route ? route.active?.distanceMeters : selected.remaining_distance_meters : null)} detail={formatDuration(freshLocation ? route ? route.active?.durationSeconds : selected.remaining_duration_seconds : null)}/>
            <MetricCard label="TAHMİNİ VARIŞ" value={visibleEta ? fmtTime(visibleEta, intlLocale()) : "—"} detail={visibleEta ? workspaceCopy.estimateFromLocation : workspaceCopy.noCurrentEstimate}/>
          </UiNode>

          <UiNode as="div" className="route-card" style={ui.routeCard}>
            <UiNode as="div" style={ui.routePoint}><UiNode as="span" style={ui.routeDot}/><UiNode as="div" className="dy-title-detail"><UiNode as="small">ALIM NOKTASI</UiNode><UiNode as="strong">{selected.pickup_label || orgMap.get(selected.from_org_id)?.name || "Başlangıç kurum"}</UiNode><UiNode as="span">{selected.pickup_address_text || "Kurum adresi henüz eklenmedi"}</UiNode><UiNode as="span">{selected.pickup_at ? fmt(selected.pickup_at, intlLocale()) : "Henüz alınmadı"}</UiNode></UiNode></UiNode>
            <UiNode as="div" className="route-line" style={ui.routeLine}><UiNode as="span"/></UiNode>
            <UiNode as="div" style={ui.routePoint}><UiNode as="span" style={{ ...ui.routeDot, background: selected.status === "delivered" ? dy.accent : dy.border }}/><UiNode as="div" className="dy-title-detail"><UiNode as="small">TESLİM NOKTASI</UiNode><UiNode as="strong">{selected.dropoff_label || orgMap.get(selected.to_org_id)?.name || "Varış kurum"}</UiNode><UiNode as="span">{selected.dropoff_address_text || "Kurum adresi henüz eklenmedi"}</UiNode><UiNode as="span">{selected.delivered_at ? fmt(selected.delivered_at, intlLocale()) : "Teslim bekleniyor"}</UiNode></UiNode></UiNode>
          </UiNode>

          <UiNode as="div" className="detail-grid" style={ui.detailGrid}>
            <Info label="Kurye" value={selected.courier_name || orgMap.get(selected.courier_org_id ?? "")?.name || "Atanmadı"}/>
            <Info label="Son güncelleme" value={fmt(selected.updated_at, intlLocale())}/>
            <Info label="Vaka durumu" value={caseMap.get(selected.case_id)?.status ?? "—"}/>
            <Info label="Rota koordinatları" value={selected.pickup_lat != null && selected.dropoff_lat != null ? "Kurum adreslerinden hazır" : "Adres koordinatı eksik"}/>
            <Info label="Canlı konum" value={location ? `${freshness} · ${relativeTime(location.recorded_at)}` : "Konum paylaşılmadı"}/>
            {selected.status === "delivered" && <Info label="Gerçek taşıma" value={`${formatDistance(selected.actual_distance_meters)} · ${formatDuration(selected.actual_duration_seconds)}`}/>} 
          </UiNode>

          {location && <UiNode as="div" style={ui.locationCard}><UiNode as="div"><UiNode as="p" style={ui.eyebrow}>CANLI KONUM · {freshness.toUpperCase()}</UiNode><UiNode as="strong">{location.speed_kmh != null ? <UiMessage source="{0} km/sa" values={[location.speed_kmh.toFixed(0)]} userValues={[]}/> : "Konum güncellendi"}</UiNode><UiNode as="span">{fmt(location.recorded_at, intlLocale())} · doğruluk {location.accuracy_m != null ? <UiMessage source="{0} m" values={[location.accuracy_m.toFixed(0)]} userValues={[]}/> : "—"}</UiNode></UiNode><UiNode as="div" style={ui.coordinate}>{location.latitude.toFixed(5)}<UiNode as="br"/>{location.longitude.toFixed(5)}</UiNode></UiNode>}

          <UiNode as="div" style={ui.progress}>{FLOW.map((step, index) => { const currentIndex = FLOW.indexOf(selected.status); const done = currentIndex >= index && selected.status !== "cancelled"; return <UiNode as="div" key={step} style={ui.progressStep}><UiNode as="span" style={{ ...ui.progressDot, background: done ? dy.accent : dy.surface2, borderColor: done ? dy.accent : dy.border }}>{index + 1}</UiNode><UiNode as="strong">{statusLabel(step)}</UiNode></UiNode>; })}</UiNode>

          {proof && <UiNode as="section" style={ui.proofCard}>
            <UiNode as="div" style={ui.proofHead}><UiNode as="div"><UiNode as="p" style={ui.eyebrow}>TESLİMAT KANITI</UiNode><UiNode as="h3" style={ui.operatorTitle}>{proof.recipient_name}</UiNode><UiNode as="span">{fmt(proof.created_at, intlLocale())}</UiNode></UiNode><UiNode as="strong" style={ui.proofBadge}>{workspaceCopy.proofRecorded}</UiNode></UiNode>
            <UiNode as="div" className="detail-grid" style={ui.detailGrid}><Info label="Teslim alan" value={proof.recipient_name}/><Info label="Kod" value={proof.confirmation_code_last4 ? `•••• ${proof.confirmation_code_last4}` : "Kullanılmadı"}/></UiNode>
            {proof.delivery_note && <UiNode data-dy-copy-stack as="div" style={ui.notes}><UiNode as="strong">Kurye notu</UiNode><UiNode as="span">{proof.delivery_note}</UiNode></UiNode>}
            {proofPhotoUrl && <UiNode as="a" href={proofPhotoUrl} target="_blank" rel="noreferrer" style={ui.proofPhotoLink}>Teslimat fotoğrafını aç ↗</UiNode>}
          </UiNode>}

          {view === 'map' && (
          <CourierRouteMap key={selected.id} points={selectedMapPoints} trackingCode={selected.tracking_code || shortId(selected.id)} route={route} routeBusy={routeBusy} routeError={routeError} onRefresh={() => { void loadLocation(selected.id); void loadRoute(selected.id, true); }}/>
          )}
          {shipmentEvents && shipmentEvents.length > 0 && <UiNode as="section" translateChildren={false} className="logistics-events" aria-label={workspaceCopy.events}>
            <UiNode as="h3">{workspaceCopy.events}</UiNode>
            <UiNode as="ol">{shipmentEvents.map(event => <UiNode as="li" key={event.id}>
              <UiNode as="time" dateTime={event.occurred_at}>{fmt(event.occurred_at, intlLocale())}</UiNode>
              <UiNode as="span">{event.event_type === 'status_changed' ? uiText(statusLabel(event.to_status)) : workspaceCopy.eventLabels[event.event_type]}</UiNode>
            </UiNode>)}</UiNode>
          </UiNode>}
          {participantNote && <UiNode data-dy-copy-stack as="div" style={ui.notes}><UiNode as="strong">Gönderi notu</UiNode><UiNode as="span"><UserText>{participantNote}</UserText></UiNode></UiNode>}
        </> : <UiNode as="p" className="logistics-empty">{workspaceCopy.choose}</UiNode>}
            </UiNode>
          </UiNode>
        </>}
      </>}
    </UiNode>;
}
function Info({ label, value }: {
    label: string;
    value: string;
}) { return <UiNode as="div" style={ui.info}><UiNode as="span">{label}</UiNode><UiNode as="strong">{value}</UiNode></UiNode>; }
function MetricCard({ label, value, detail }: {
    label: string;
    value: string;
    detail: string;
}) {
    const { t: uiText } = useTranslation();
    return <UiNode as="div" style={ui.metricCard}><UiNode as="small">{uiText(label)}</UiNode><UiNode as="strong">{value}</UiNode><UiNode as="span">{detail}</UiNode></UiNode>;
}
function Status({ value, large = false }: {
    value: ShipmentStatus;
    large?: boolean;
}) { return <UiNode as="span" style={{ ...ui.status, fontSize: large ? 14 : 12, padding: large ? "7px 10px" : "5px 7px" }}>{statusLabel(value)}</UiNode>; }
function statusLabel(v: ShipmentStatus) { return { created: "Oluşturuldu", pickup_requested: "Alım Bekliyor", picked_up: "Teslim Alındı", in_transit: "Yolda", delivered: "Teslim Edildi", cancelled: "İptal" }[v]; }
function nextShipmentStatus(v: ShipmentStatus): ShipmentStatus | null { const next: Record<ShipmentStatus, ShipmentStatus | null> = { created: "pickup_requested", pickup_requested: "picked_up", picked_up: "in_transit", in_transit: "delivered", delivered: null, cancelled: null }; return next[v]; }
function nextStatusLabel(v: ShipmentStatus) { return ({ pickup_requested: "Alım talebini başlat", picked_up: "Teslim aldım", in_transit: "Yola çıktım", delivered: "Teslimatı tamamla" } as Partial<Record<ShipmentStatus, string>>)[v] ?? "Sonraki adım"; }
function fmt(v: string, localeTag: string = "tr-TR") {
    try {
        return new Intl.DateTimeFormat(localeTag, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(v));
    }
    catch {
        return v;
    }
}
function fmtTime(v: string, localeTag: string = "tr-TR") {
    try {
        return new Intl.DateTimeFormat(localeTag, { hour: "2-digit", minute: "2-digit" }).format(new Date(v));
    }
    catch {
        return v;
    }
}
function shortId(v: string) { return `SHP-${v.slice(0, 8).toUpperCase()}`; }
function relativeTime(value: string) {
    const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60)
        return "az önce";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60)
        return `${minutes} dk önce`;
    const hours = Math.round(minutes / 60);
    if (hours < 24)
        return `${hours} sa önce`;
    return `${Math.round(hours / 24)} gün önce`;
}
function formatDistance(value: number | null | undefined) {
    if (value == null || !Number.isFinite(value))
        return "—";
    return value < 1000 ? `${Math.round(value)} m` : `${(value / 1000).toFixed(value < 10000 ? 1 : 0)} km`;
}
function formatDuration(value: number | null | undefined) {
    if (value == null || !Number.isFinite(value))
        return "—";
    const minutes = Math.max(0, Math.round(value / 60));
    if (minutes < 60)
        return `${minutes} dk`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} sa ${rest} dk` : `${hours} sa`;
}
function buildNavigationHref(shipment: Shipment, location: Location | null) {
    if (shipment.status === "delivered" || shipment.status === "cancelled")
        return null;
    const target = (shipment.status === "created" || shipment.status === "pickup_requested")
        ? shipment.pickup_lat != null && shipment.pickup_lng != null ? [shipment.pickup_lat, shipment.pickup_lng] : null
        : shipment.dropoff_lat != null && shipment.dropoff_lng != null ? [shipment.dropoff_lat, shipment.dropoff_lng] : null;
    if (!target)
        return null;
    const params = new URLSearchParams({ api: "1", destination: `${target[0]},${target[1]}`, travelmode: "driving", dir_action: "navigate" });
    if (location)
        params.set("origin", `${location.latitude},${location.longitude}`);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
}
function buildMapPoints(shipment: Shipment, location: Location | null, orgMap: Map<string, Org>): MapPoint[] {
    const points: MapPoint[] = [];
    if (shipment.pickup_lat != null && shipment.pickup_lng != null)
        points.push({ latitude: shipment.pickup_lat, longitude: shipment.pickup_lng, label: shipment.pickup_label || orgMap.get(shipment.from_org_id)?.name || "Alım noktası", kind: "pickup" });
    if (location)
        points.push({ latitude: location.latitude, longitude: location.longitude, label: shipment.courier_name || "Kurye konumu", kind: "courier" });
    if (shipment.dropoff_lat != null && shipment.dropoff_lng != null)
        points.push({ latitude: shipment.dropoff_lat, longitude: shipment.dropoff_lng, label: shipment.dropoff_label || orgMap.get(shipment.to_org_id)?.name || "Teslim noktası", kind: "dropoff" });
    return points;
}
function CourierRouteMap({ points, trackingCode, route, routeBusy, routeError, onRefresh }: {
    points: MapPoint[];
    trackingCode: string;
    route: RouteResponse | null;
    routeBusy: boolean;
    routeError: string;
    onRefresh: () => void;
}) {
    const { locale } = useTranslation();
    const copy = logisticsWorkspaceText(locale);
    const pickup = points.find(point => point.kind === 'pickup');
    const dropoff = points.find(point => point.kind === 'dropoff');
    const googleMapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY?.trim();
    const [showMap, setShowMap] = useState(false);
    const mapTitle = copy.mapTitle(trackingCode);
    const mapHref = pickup && dropoff && googleMapsKey && showMap
        ? `https://www.google.com/maps/embed/v1/directions?${new URLSearchParams({key:googleMapsKey,origin:`${pickup.latitude},${pickup.longitude}`,destination:`${dropoff.latitude},${dropoff.longitude}`,mode:'driving',units:'metric',language:locale})}`
        : null;
    return <UiNode as="section" className="logistics-route" aria-label={copy.views.map} translateChildren={false}>
        <UiNode as="div" className="logistics-section-head" translateChildren={false}>
            <UiNode as="h3">{copy.views.map}</UiNode>
            <UiNode as="div" className="logistics-route-actions">
                {pickup && dropoff && googleMapsKey && <UiNode as="button" type="button" onClick={() => setShowMap(value => !value)}>{showMap ? copy.closeMap : copy.openMap}</UiNode>}
                {pickup && dropoff && <UiNode as="button" type="button" disabled={routeBusy} onClick={onRefresh}>{copy.refreshRoute}</UiNode>}
            </UiNode>
        </UiNode>
        <UiNode as="p" role="status">{routeError || (route ? [copy.plannedRoute, formatDistance(route.planned.distanceMeters), formatDuration(route.planned.durationSeconds)].join(' · ') : pickup && dropoff ? copy.routeUnavailable : copy.routeMissing)}</UiNode>
        {mapHref && <UiNode as="iframe" title={mapTitle} src={mapHref} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>}
        {points.length > 0 && <UiNode as="dl" className="logistics-route-points">
            {points.map(point => <UiNode as="div" key={point.kind} translateChildren={false}>
                <UiNode as="dt">{copy.pointLabels[point.kind]}</UiNode>
                <UiNode as="dd"><UserText>{point.label}</UserText> · {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</UiNode>
            </UiNode>)}
        </UiNode>}
    </UiNode>;
}
const ui: Record<string, CSSProperties> = {
    eyebrow: { margin: "14px 0 7px", color: dy.accent, fontSize: 13, fontWeight: 900, letterSpacing: ".15em" },
    searchInput: { minHeight: 42, padding: "0 12px", borderRadius: 10, border: `1px solid ${dy.border}`, background: dy.input, color: dy.text, outline: "none" },
    status: { borderRadius: 999, background: dy.accentSoft, color: dy.accent, fontWeight: 900, whiteSpace: "nowrap" },
    routeMetrics: { marginTop: 10, display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 },
    metricCard: { minHeight: 92, padding: 12, display: "grid", gap: 5, alignContent: "center", border: `1px solid ${dy.border}`, borderRadius: 12, background: dy.input },
    routeCard: { marginTop: 10, padding: 16, display: "grid", gridTemplateColumns: "minmax(0,1fr) 100px minmax(0,1fr)", alignItems: "center", gap: 10, border: `1px solid ${dy.border}`, borderRadius: 14, background: dy.surface2 },
    routePoint: { display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 },
    routeDot: { width: 14, height: 14, marginTop: 5, borderRadius: 999, background: dy.accent, boxShadow: `0 0 0 5px ${dy.accentSoft}` },
    routeLine: { height: 2, background: dy.border, position: "relative" },
    detailGrid: { marginTop: 10, display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 8 },
    info: { minHeight: 76, padding: 11, display: "grid", gap: 5, border: `1px solid ${dy.border}`, borderRadius: 11, background: dy.input, color: dy.muted, fontSize: 13 },
    locationCard: { marginTop: 10, padding: 13, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", border: `1px solid ${dy.border}`, borderRadius: 12, background: dy.accentSoft },
    coordinate: { fontFamily: "ui-monospace,SFMono-Regular,Menlo,monospace", color: dy.accent, fontSize: 13, textAlign: "right", whiteSpace: "nowrap" },
    progress: { marginTop: 13, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(115px,1fr))", gap: 7 },
    progressStep: { minHeight: 78, padding: 8, display: "grid", placeItems: "center", alignContent: "center", gap: 6, border: `1px solid ${dy.border}`, borderRadius: 10, background: dy.surface2, textAlign: "center", fontSize: 13 },
    progressDot: { width: 27, height: 27, display: "grid", placeItems: "center", borderRadius: 999, border: "1px solid", color: dy.accentContrast, fontWeight: 900 },
    operatorPanel: { marginTop: 14, padding: 14, display: "grid", gap: 11, border: `1px solid ${dy.border}`, borderRadius: 14, background: dy.surface2 },
    operatorTitle: { margin: "2px 0 0", fontSize: 19 },
    field: { display: "grid", gap: 5, color: dy.muted, fontSize: 13, fontWeight: 750 },
    select: { minHeight: 42, padding: "0 10px", borderRadius: 10, border: `1px solid ${dy.border}`, background: dy.input, color: dy.text, fontSize: 13 },
    actionRow: { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 7 },
    primaryButton: { minHeight: 40, border: 0, borderRadius: 10, background: dy.accent, color: dy.accentContrast, fontWeight: 900, fontSize: 13, cursor: "pointer" },
    secondaryButton: { minHeight: 40, border: `1px solid ${dy.border}`, borderRadius: 10, background: dy.input, color: dy.text, fontWeight: 850, fontSize: 13, cursor: "pointer" },
    navigationLink: { minHeight: 40, display: "grid", placeItems: "center", borderRadius: 10, background: dy.accentSoft, color: dy.accent, textDecoration: "none", fontWeight: 900, fontSize: 13 },
    notes: { marginTop: 10, padding: 11, display: "grid", gap: 5, borderRadius: 11, border: `1px solid ${dy.border}`, background: dy.input, color: dy.muted, fontSize: 13 },
    proofForm: { marginTop: 14, padding: 14, display: "grid", gap: 11, border: `1px solid ${dy.accent}`, borderRadius: 14, background: dy.accentSoft },
    formHint: { margin: "6px 0 0", color: dy.muted, fontSize: 13 },
    formGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 8 },
    textarea: { minHeight: 96, padding: 12, borderRadius: 10, border: `1px solid ${dy.border}`, background: dy.input, color: dy.text, resize: "vertical", outline: "none" },
    fileField: { display: "grid", gap: 6, padding: 12, border: `1px dashed ${dy.border}`, borderRadius: 10, color: dy.muted, fontSize: 13 },
    proofCard: { marginTop: 14, padding: 14, display: "grid", gap: 10, border: `1px solid ${dy.border}`, borderRadius: 14, background: dy.surface2 },
    proofHead: { display: "flex", justifyContent: "space-between", gap: 14, alignItems: "flex-start" },
    proofBadge: { padding: "7px 9px", borderRadius: 999, background: dy.accentSoft, color: dy.accent, fontSize: 11, letterSpacing: ".08em" },
    proofPhotoLink: { display: "inline-flex", width: "fit-content", padding: "9px 11px", borderRadius: 9, background: dy.accentSoft, color: dy.accent, textDecoration: "none", fontWeight: 900, fontSize: 13 },
};

"use client";
import { tableRowNavigation } from '@/lib/table-row-navigation';
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useRef, useState } from "react";
import DentayaIcon from "@/app/DentayaIcon";
import "./laboratory-directory.css";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { canManageClinicRecords } from "../../../electron/workspace-policy.cjs";
import { getActiveMembership, isOrganizationId, type Workspace } from "@/lib/workspace-membership";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
type LabProfile = {
    organization_id: string;
    description: string | null;
    city: string | null;
    district: string | null;
    specialties: string[];
    turnaround_days: number | null;
    accepts_new_cases: boolean;
    website: string | null;
    contact_email: string | null;
    services: string[];
    supported_materials: string[];
    software_stack: string[];
    delivery_regions: string[];
    supports_express: boolean;
    pickup_available: boolean;
    verification_status: "unverified" | "profile_verified" | "pilot_verified";
    demo_rating: number | null;
    demo_review_count: number;
};
type Lab = LabProfile & {
    id: string;
    name: string;
    demo_mode: boolean;
};
async function loadLabs(signal: AbortSignal) {
    const { data: orgRows, error: orgError } = await supabase.from("organizations")
        .select("id,name,org_type,demo_mode,directory_visible")
        .eq("org_type", "laboratory").eq("directory_visible", true)
        .order("name").order("id").limit(150).abortSignal(signal);
    if (orgError) throw orgError;
    if (!orgRows?.length) return [];
    const { data: profileRows, error: profileError } = await supabase.from("lab_profiles")
        .select("organization_id,description,city,district,specialties,turnaround_days,accepts_new_cases,website,contact_email,services,supported_materials,software_stack,delivery_regions,supports_express,pickup_available,verification_status,demo_rating,demo_review_count")
        .in("organization_id", orgRows.map(org => org.id)).abortSignal(signal);
    if (profileError) throw profileError;
    const typedProfiles = (profileRows ?? []) as LabProfile[];
    const profileMap = new Map<string, LabProfile>(typedProfiles.map((p) => [p.organization_id, p]));
    const rows: Lab[] = (orgRows ?? []).map((o) => {
        const profile = profileMap.get(o.id);
        return {
            id: o.id,
            name: o.name,
            demo_mode: Boolean(o.demo_mode),
            organization_id: o.id,
            description: profile?.description ?? null,
            city: profile?.city ?? null,
            district: profile?.district ?? null,
            specialties: profile?.specialties ?? [],
            turnaround_days: profile?.turnaround_days ?? null,
            accepts_new_cases: profile?.accepts_new_cases ?? true,
            website: profile?.website ?? null,
            contact_email: profile?.contact_email ?? null,
            services: profile?.services ?? [],
            supported_materials: profile?.supported_materials ?? [],
            software_stack: profile?.software_stack ?? [],
            delivery_regions: profile?.delivery_regions ?? [],
            supports_express: profile?.supports_express ?? false,
            pickup_available: profile?.pickup_available ?? false,
            verification_status: profile?.verification_status ?? "unverified",
            demo_rating: profile?.demo_rating ?? null,
            demo_review_count: profile?.demo_review_count ?? 0,
        };
    });
    return rows;
}

export default function LabsPage() {
    const { workspace } = useWorkspaceSession();
    if (!workspace || !["clinic", "laboratory"].includes(workspace.type)) return null;
    return <Directory key={[workspace.userId, workspace.id, workspace.role].join("/")} workspace={workspace}/>;
}

function Directory({ workspace }: { workspace: Workspace }) {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [labs, setLabs] = useState<Lab[]>([]);
    const [reload, setReload] = useState(0);
    const [loadError, setLoadError] = useState(false);
    const opening = useRef<AbortController | null>(null);
    const [search, setSearch] = useState("");
    const [city, setCity] = useState("all");
    const [specialty, setSpecialty] = useState("all");
    const [expressOnly, setExpressOnly] = useState(false);
    const [sort, setSort] = useState<"recommended" | "fastest" | "name">("recommended");
    const [selection, setSelection] = useState(workspace.type === "laboratory" ? workspace.id : "");
    const [busyLab, setBusyLab] = useState("");
    const [message, setMessage] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        void loadLabs(controller.signal).then(rows => {
            if (!controller.signal.aborted) setLabs(rows);
        }).catch(() => {
            if (!controller.signal.aborted) setLoadError(true);
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false);
        });
        return () => {
            controller.abort();
            opening.current?.abort();
            opening.current = null;
        };
    }, [reload]);

    function retry() {
        setLoadError(false);
        setLoading(true);
        setReload(value => value + 1);
    }
    const cities = useMemo(() => [...new Set(labs.map((x) => x.city).filter(Boolean) as string[])].sort(), [labs]);
    const specialties = useMemo(() => [...new Set(labs.flatMap((x) => [...x.specialties, ...x.services]))].sort(), [labs]);
    const filtered = useMemo(() => {
        const needle = search.trim().toLocaleLowerCase("tr-TR");
        const result = labs.filter((lab) => {
            if (city !== "all" && lab.city !== city)
                return false;
            if (specialty !== "all" && ![...lab.specialties, ...lab.services].includes(specialty))
                return false;
            if (expressOnly && !lab.supports_express)
                return false;
            if (!needle)
                return true;
            const hay = [lab.name, lab.description, lab.city, lab.district, ...lab.specialties, ...lab.services, ...lab.supported_materials, ...lab.software_stack]
                .filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
            return hay.includes(needle);
        });
        return result.sort((a, b) => {
            if (sort === "fastest")
                return (a.turnaround_days ?? 999) - (b.turnaround_days ?? 999);
            if (sort === "name")
                return a.name.localeCompare(b.name, "tr");
            const scoreA = (a.demo_rating ?? 0) * 10 - (a.turnaround_days ?? 10) + (a.supports_express ? 2 : 0) + (a.verification_status !== "unverified" ? 2 : 0);
            const scoreB = (b.demo_rating ?? 0) * 10 - (b.turnaround_days ?? 10) + (b.supports_express ? 2 : 0) + (b.verification_status !== "unverified" ? 2 : 0);
            return scoreB - scoreA;
        });
    }, [labs, search, city, specialty, expressOnly, sort]);
    async function openConversation(lab: Lab) {
        if (!canManageClinicRecords(workspace) || opening.current) return;
        const controller = new AbortController();
        const { signal } = controller;
        opening.current = controller;
        setBusyLab(lab.id);
        setMessage("");
        try {
            const { data: auth } = await supabase.auth.getSession();
            if (signal.aborted) return;
            if (auth.session?.user.id !== workspace.userId) throw new Error("Oturum bilgisi yenilenemedi. Sayfayı yenileyip tekrar giriş yapman gerekebilir.");
            const { data: active } = await getActiveMembership(workspace.userId);
            if (signal.aborted) return;
            if (!active || active.organization_id !== workspace.id ||
                !canManageClinicRecords({type: workspace.type, role: active.role})) {
                setMessage("Bu işlem için yetkin yok.");
                return;
            }
            const fields = "id,clinic_org_id,lab_org_id";
            const findThread = () => supabase.from("organization_conversations").select(fields)
                .eq("clinic_org_id", workspace.id).eq("lab_org_id", lab.id).abortSignal(signal).maybeSingle();
            // Never upsert here. Reopening a thread must preserve its author, state and timestamps.
            let result = await findThread();
            if (signal.aborted) return;
            if (!result.error && !result.data) {
                result = await supabase.from("organization_conversations").insert({
                    clinic_org_id: workspace.id, lab_org_id: lab.id, status: "active", created_by: workspace.userId,
                }).select(fields).abortSignal(signal).single();
                if (!signal.aborted && result.error?.code === "23505") result = await findThread();
            }
            if (signal.aborted) return;
            const { data, error } = result;
            if (error || !data || !isOrganizationId(data.id) ||
                data.clinic_org_id !== workspace.id || data.lab_org_id !== lab.id) throw new Error("İşlem tamamlanamadı. Lütfen tekrar dene.");
            router.push('/messages?conversation=' + encodeURIComponent(data.id));
        } catch {
            if (!signal.aborted) setMessage("İşlem tamamlanamadı. Lütfen tekrar dene.");
        } finally {
            if (opening.current === controller) {
                opening.current = null;
                setBusyLab("");
            }
        }
    }
    if (loading) return <LoadingExperience title="Laboratuvar dizini yükleniyor…"/>;
    const selected = filtered.find(lab => lab.id === selection) ?? filtered[0];
    return (
        <UiNode as="main" className="lab-directory">
            <UiNode as="header" className="lab-directory-header">
                <DentayaIcon name="lab" size={18}/>
                <UiNode as="h1">Laboratuvar Ağı</UiNode>
            </UiNode>
            {message && <UiNode as="p" className="lab-directory-error" role="alert">{uiText(message)}</UiNode>}
            {loadError && <UiNode as="div" className="lab-directory-error" role="alert">
                <UiNode as="span">Laboratuvar dizini yüklenemedi.</UiNode>
                <UiNode as="button" type="button" onClick={retry}>Yenile</UiNode>
            </UiNode>}
            <UiNode as="section" className="lab-directory-filters" aria-label="Arama ve filtreler">
                <UiNode as="input" type="search" aria-label="Lab, uzmanlık, materyal veya yazılım ara"
                    value={search} onChange={event => setSearch(event.target.value)} placeholder="Lab, uzmanlık, materyal veya yazılım ara"/>
                <UiNode as="select" aria-label="Şehir" value={city} onChange={event => setCity(event.target.value)}>
                    <UiNode as="option" value="all">Tüm şehirler</UiNode>
                    {cities.map(value => <UiNode as="option" key={value} value={value}><UserText>{value}</UserText></UiNode>)}
                </UiNode>
                <UiNode as="select" aria-label="Uzmanlık" value={specialty} onChange={event => setSpecialty(event.target.value)}>
                    <UiNode as="option" value="all">Tüm uzmanlıklar</UiNode>
                    {specialties.map(value => <UiNode as="option" key={value} value={value}><UserText>{value}</UserText></UiNode>)}
                </UiNode>
                <UiNode as="select" aria-label="Sırala" value={sort} onChange={event => setSort(event.target.value as typeof sort)}>
                    <UiNode as="option" value="recommended">Önerilen</UiNode>
                    <UiNode as="option" value="fastest">En hızlı</UiNode>
                    <UiNode as="option" value="name">Ada göre</UiNode>
                </UiNode>
                <UiNode as="label"><UiNode as="input" type="checkbox" checked={expressOnly} onChange={event => setExpressOnly(event.target.checked)}/> Express</UiNode>
            </UiNode>
            <UiNode as="div" className="lab-directory-work">
                <UiNode as="section" className="lab-directory-register" aria-label="Laboratuvarlar">
                    <UiNode as="table">
                        <UiNode as="thead"><UiNode as="tr">
                            <UiNode as="th" scope="col">Laboratuvar</UiNode>
                            <UiNode as="th" scope="col">Konum</UiNode>
                            <UiNode as="th" scope="col">Teslim</UiNode>
                            <UiNode as="th" scope="col">Yeni vaka</UiNode>
                        </UiNode></UiNode>
                        <UiNode as="tbody">{filtered.map((lab, index) => (
                            <UiNode as="tr" data-active={selected?.id === lab.id} key={lab.id}>
                                <UiNode as="td">
                                    <UiNode as="button" type="button" className="lab-directory-select" aria-pressed={selected?.id === lab.id}
                                        {...tableRowNavigation(filtered, index, selected?.id, setSelection)} onClick={() => setSelection(lab.id)}>
                                        <UserText>{lab.name}</UserText>
                                        {lab.demo_mode && <UiNode as="small">Demo</UiNode>}
                                    </UiNode>
                                </UiNode>
                                <UiNode as="td"><UserText>{[lab.district, lab.city].filter(Boolean).join(", ") || "—"}</UserText></UiNode>
                                <UiNode as="td">{lab.turnaround_days == null ? "—" : <UiMessage source="{0} gün" values={[lab.turnaround_days]} userValues={[]}/>}</UiNode>
                                <UiNode as="td"><UiNode as="span" className="lab-directory-state" data-open={lab.accepts_new_cases}>{lab.accepts_new_cases ? "Açık" : "Kapalı"}</UiNode></UiNode>
                            </UiNode>
                        ))}</UiNode>
                    </UiNode>
                    {!loadError && !filtered.length && <UiNode as="p" className="lab-directory-empty" role="status">Filtrelere uyan laboratuvar bulunamadı.</UiNode>}
                </UiNode>
                {selected && <UiNode as="aside" className="lab-directory-properties" aria-labelledby="lab-directory-selected">
                    <UiNode as="h2" id="lab-directory-selected"><UserText>{selected.name}</UserText></UiNode>
                    <UiNode as="div" className="lab-directory-properties-body">
                        {selected.verification_status !== "unverified" && <UiNode as="p" className="lab-directory-verification">Doğrulandı</UiNode>}
                        {selected.description && <UiNode as="p"><UserText>{selected.description}</UserText></UiNode>}
                        <UiNode as="dl">
                            <LabProperty label="Uzmanlık" values={selected.specialties}/>
                            <LabProperty label="Hizmetler" values={selected.services}/>
                            <LabProperty label="Materyal" values={selected.supported_materials}/>
                            <LabProperty label="Dijital altyapı" values={selected.software_stack}/>
                            <LabProperty label="Teslimat bölgeleri" values={selected.delivery_regions}/>
                            <LabProperty label="Alım" values={[uiText(selected.pickup_available ? "Var" : "Yok")]}/>
                            <LabProperty label="Express" values={[uiText(selected.supports_express ? "Var" : "Yok")]}/>
                            {selected.demo_mode && selected.demo_rating != null && <UiNode as="div">
                                <UiNode as="dt">Demo puanı</UiNode>
                                <UiNode as="dd">{new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(selected.demo_rating)} <UiNode as="small">({selected.demo_review_count})</UiNode></UiNode>
                            </UiNode>}
                        </UiNode>
                    </UiNode>
                    {canManageClinicRecords(workspace) && <UiNode as="footer">
                        <UiNode as="button" type="button" disabled={Boolean(busyLab)} onClick={() => void openConversation(selected)}>
                            {busyLab === selected.id ? "Açılıyor…" : "Mesaj Gönder"}
                        </UiNode>
                    </UiNode>}
                </UiNode>}
            </UiNode>
            <UiNode as="footer" className="lab-directory-footer">
                <UiNode as="span">{filtered.length} {uiText("laboratuvar gösteriliyor")}</UiNode>
                <UiNode as="span">{filtered.filter(lab => lab.accepts_new_cases).length} {uiText("tanesi yeni vaka kabul ediyor")}</UiNode>
            </UiNode>
        </UiNode>
    );
}

function LabProperty({ label, values }: { label: string; values: string[] }) {
    const { t: uiText } = useTranslation();
    if (!values.length) return null;
    return <UiNode as="div"><UiNode as="dt">{uiText(label)}</UiNode><UiNode as="dd"><UserText>{values.join(", ")}</UserText></UiNode></UiNode>;
}

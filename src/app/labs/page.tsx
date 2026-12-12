"use client";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState } from "react";
import DentayaIcon from "@/app/DentayaIcon";
import "./laboratory-directory.css";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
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
type CurrentOrg = {
    id: string;
    name: string;
    org_type: "clinic" | "laboratory" | "courier";
};
export default function LabsPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [labs, setLabs] = useState<Lab[]>([]);
    const [currentOrg, setCurrentOrg] = useState<CurrentOrg | null>(null);
    const [userId, setUserId] = useState("");
    const [search, setSearch] = useState("");
    const [city, setCity] = useState("all");
    const [specialty, setSpecialty] = useState("all");
    const [expressOnly, setExpressOnly] = useState(false);
    const [sort, setSort] = useState<"recommended" | "fastest" | "name">("recommended");
    const [selection, setSelection] = useState("");
    const [busyLab, setBusyLab] = useState("");
    const [message, setMessage] = useState("");
    useEffect(() => {
        let active = true;
        async function init() {
            const { data: authData } = await supabase.auth.getSession();
            const user = authData.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            setUserId(user.id);
            const { data: membership } = await getActiveMembership(user.id);
            if (!membership) {
                setMessage("Aktif kurum bulunamadı.");
                setLoading(false);
                return;
            }
            const { data: org } = await supabase
                .from("organizations")
                .select("id,name,org_type")
                .eq("id", membership.organization_id)
                .maybeSingle();
            if (!org) {
                setMessage("Kurum bilgisi alınamadı.");
                setLoading(false);
                return;
            }
            const typedOrg = org as CurrentOrg;
            if (typedOrg.org_type !== "clinic") {
                router.replace("/lab");
                return;
            }
            if (!active)
                return;
            setCurrentOrg(typedOrg);
            await loadLabs();
            setLoading(false);
        }
        void init();
        return () => { active = false; };
    }, [router]);
    async function loadLabs() {
        const [{ data: orgRows, error: orgError }, { data: profileRows, error: profileError }] = await Promise.all([
            supabase
                .from("organizations")
                .select("id,name,org_type,demo_mode,directory_visible")
                .eq("org_type", "laboratory")
                .eq("directory_visible", true)
                .order("name").limit(150),
            supabase
                .from("lab_profiles")
                .select("organization_id,description,city,district,specialties,turnaround_days,accepts_new_cases,website,contact_email,services,supported_materials,software_stack,delivery_regions,supports_express,pickup_available,verification_status,demo_rating,demo_review_count").limit(150),
        ]);
        if (orgError || profileError) {
            setMessage(orgError?.message ?? profileError?.message ?? "Laboratuvar dizini yüklenemedi.");
            return;
        }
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
        setLabs(rows);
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
        if (!currentOrg || currentOrg.org_type !== "clinic")
            return;
        setBusyLab(lab.id);
        setMessage("");
        const { data, error } = await supabase
            .from("organization_conversations")
            .upsert({
            clinic_org_id: currentOrg.id,
            lab_org_id: lab.id,
            status: "active",
            created_by: userId || null,
            updated_at: new Date().toISOString(),
        }, { onConflict: "clinic_org_id,lab_org_id" })
            .select("id")
            .single();
        setBusyLab("");
        if (error) {
            setMessage(error.message);
            return;
        }
        router.push(`/messages?conversation=${data.id}`);
    }
    if (loading) return <LoadingExperience title="Laboratuvar dizini yükleniyor…"/>;
    const selected = filtered.find(lab => lab.id === selection) ?? filtered[0];
    return (
        <UiNode as="main" className="lab-directory">
            <UiNode as="header" className="lab-directory-header">
                <DentayaIcon name="lab" size={18}/>
                <UiNode as="h1">Laboratuvar Ağı</UiNode>
            </UiNode>
            {message && <UiNode as="p" className="lab-directory-error" role="alert"><UserText>{message}</UserText></UiNode>}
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
                        <UiNode as="tbody">{filtered.map(lab => (
                            <UiNode as="tr" data-active={selected?.id === lab.id} key={lab.id}>
                                <UiNode as="td">
                                    <UiNode as="button" type="button" className="lab-directory-select" aria-pressed={selected?.id === lab.id}
                                        onClick={() => setSelection(lab.id)}>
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
                    {!filtered.length && <UiNode as="p" className="lab-directory-empty" role="status">Filtrelere uyan laboratuvar bulunamadı.</UiNode>}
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
                    <UiNode as="footer">
                        <UiNode as="button" type="button" disabled={Boolean(busyLab)} onClick={() => void openConversation(selected)}>
                            {busyLab === selected.id ? "Açılıyor…" : "Mesaj Gönder"}
                        </UiNode>
                    </UiNode>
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

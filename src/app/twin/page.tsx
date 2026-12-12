"use client";
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import UserText from "@/lib/i18n/UserText";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState, } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import "../pilot-check/checks-desktop.css";
import "./twin-register.css";
import { getActiveMembership } from "@/lib/workspace-membership";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
type Patient = {
    id: string;
    external_ref: string | null;
    first_name: string;
    last_name: string;
    date_of_birth: string | null;
    demo_mode: boolean;
};
type Scan = {
    id: string;
    patient_id: string;
    scan_ref: string;
    captured_at: string;
    arch: string;
    scanner_brand: string | null;
    scanner_model: string | null;
    completeness_score: number | null;
    occlusion_rms_mm: number | null;
    demo_mode: boolean;
};
type ToothStatus = {
    patient_id: string;
    tooth_code: string;
    condition: string;
    material: string | null;
    shade: string | null;
};
type DentalRecord = {
    patient_id: string;
    record_type: string;
    recorded_at: string;
};
type Annotation = {
    scan_id: string;
    severity: "info" | "watch" | "attention";
};
export default function DentalTwinPage() {
    const { t: uiText, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [patients, setPatients] = useState<Patient[]>([]);
    const [scans, setScans] = useState<Scan[]>([]);
    const [toothStatuses, setToothStatuses,] = useState<ToothStatus[]>([]);
    const [dentalRecords, setDentalRecords,] = useState<DentalRecord[]>([]);
    const [annotations, setAnnotations,] = useState<Annotation[]>([]);
    const [search, setSearch] = useState("");
    const [notice, setNotice] = useState("");
    useEffect(() => {
        let active = true;
        async function initialize() {
            const { data: authData, } = await supabase.auth.getSession();
            const user = authData.session?.user;
            if (!user) {
                router.replace("/workspace");
                return;
            }
            const { data: membership, error: membershipError, } = await getActiveMembership(user.id);
            if (membershipError ||
                !membership) {
                if (active) {
                    setNotice(membershipError?.message ??
                        "Aktif kurum bulunamadı.");
                    setLoading(false);
                }
                return;
            }
            const { data: organization, error: organizationError, } = await supabase
                .from("organizations")
                .select("id,org_type")
                .eq("id", membership.organization_id)
                .maybeSingle();
            if (organizationError ||
                !organization) {
                if (active) {
                    setNotice(organizationError?.message ??
                        "Kurum bilgisi alınamadı.");
                    setLoading(false);
                }
                return;
            }
            if (organization.org_type !==
                "clinic") {
                if (active) {
                    setNotice("Dental Twin çalışma alanı şu anda klinik hesapları için açık.");
                    setLoading(false);
                }
                return;
            }
            const { data: patientData, error: patientError, } = await supabase
                .from("patients")
                .select("id,external_ref,first_name,last_name,date_of_birth,demo_mode")
                .eq("owning_org_id", organization.id)
                .order("created_at", {
                ascending: false,
            })
                .limit(300);
            if (patientError) {
                if (active) {
                    setNotice(patientError.message);
                    setLoading(false);
                }
                return;
            }
            const patientRows = (patientData ??
                []) as Patient[];
            if (!active) {
                return;
            }
            setPatients(patientRows);
            const patientIds = patientRows.map((item) => item.id);
            if (!patientIds.length) {
                setLoading(false);
                return;
            }
            const [scanResult, toothResult, recordResult,] = await Promise.all([
                supabase
                    .from("scan_sessions")
                    .select("id,patient_id,scan_ref,captured_at,arch,scanner_brand,scanner_model,completeness_score,occlusion_rms_mm,demo_mode")
                    .in("patient_id", patientIds)
                    .order("captured_at", {
                    ascending: false,
                }),
                supabase
                    .from("tooth_status")
                    .select("patient_id,tooth_code,condition,material,shade")
                    .in("patient_id", patientIds),
                supabase
                    .from("dental_records")
                    .select("patient_id,record_type,recorded_at")
                    .in("patient_id", patientIds)
                    .order("recorded_at", {
                    ascending: false,
                }),
            ]);
            if (!active) {
                return;
            }
            if (scanResult.error) {
                setNotice(scanResult.error.message);
            }
            if (toothResult.error) {
                setNotice(toothResult.error.message);
            }
            if (recordResult.error) {
                setNotice(recordResult.error.message);
            }
            const scanRows = (scanResult.data ??
                []) as Scan[];
            setScans(scanRows);
            setToothStatuses((toothResult.data ??
                []) as ToothStatus[]);
            setDentalRecords((recordResult.data ??
                []) as DentalRecord[]);
            const scanIds = scanRows.map((item) => item.id);
            if (scanIds.length) {
                const { data: annotationData, error: annotationError, } = await supabase
                    .from("scan_annotations")
                    .select("scan_id,severity")
                    .in("scan_id", scanIds);
                if (active &&
                    !annotationError) {
                    setAnnotations((annotationData ??
                        []) as Annotation[]);
                }
                if (active &&
                    annotationError) {
                    setNotice(annotationError.message);
                }
            }
            if (active) {
                setLoading(false);
            }
        }
        void initialize();
        return () => {
            active = false;
        };
    }, [router]);
    const filteredPatients = useMemo(() => {
        const query = search
            .trim()
            .toLocaleLowerCase("tr-TR");
        if (!query) {
            return patients;
        }
        return patients.filter((patient) => {
            const haystack = [
                patient.first_name,
                patient.last_name,
                patient.external_ref ??
                    "",
            ]
                .join(" ")
                .toLocaleLowerCase("tr-TR");
            return haystack.includes(query);
        });
    }, [patients, search]);
    const totalLongitudinal = useMemo(() => patients.filter((patient) => scans.filter((scan) => scan.patient_id ===
        patient.id).length >= 2).length, [patients, scans]);
    if (loading) return <LoadingExperience title="Dental Twin hazırlanıyor…"/>;
    return <UiNode as="main" className="dentaya-checks twin-register">
        <UiNode as="header" className="checks-header">
            <UiNode as="h1">Dental Twin</UiNode>
            <UiNode as="div" className="checks-actions">
                <Link href="/patients">Hasta Yönetimi</Link>
                <Link href="/scans">3D Tarama Merkezi</Link>
            </UiNode>
        </UiNode>
        {notice && <UiNode as="p" role="alert" className="checks-hint">{notice}</UiNode>}
        <UiNode as="section" className="checks-pane">
            <UiNode as="div" className="twin-tools">
                <UiNode as="label">Hasta adı veya referans ara
                    <UiNode as="input" type="search" value={search} onChange={event => setSearch(event.target.value)}/>
                </UiNode>
                <UiNode as="dl">
                    <UiNode as="dt">{uiText("Hasta")}</UiNode><UiNode as="dd">{patients.length}</UiNode>
                    <UiNode as="dt">2+ tarama kaydı</UiNode><UiNode as="dd">{totalLongitudinal}</UiNode>
                    <UiNode as="dt">Tarama</UiNode><UiNode as="dd">{scans.length}</UiNode>
                    <UiNode as="dt">Yüzey Notu</UiNode><UiNode as="dd">{annotations.length}</UiNode>
                </UiNode>
            </UiNode>
            <UiNode as="div" className="checks-table-scroll">
                <UiNode as="table" className="checks-table">
                    <UiNode as="thead"><UiNode as="tr">
                        <UiNode as="th" scope="col">{uiText("Hasta")}</UiNode>
                        <UiNode as="th" scope="col">Son tarama</UiNode>
                        <UiNode as="th" scope="col">Tarama</UiNode>
                        <UiNode as="th" scope="col">Diş Kaydı</UiNode>
                        <UiNode as="th" scope="col">Zaman Çizelgesi</UiNode>
                        <UiNode as="th" scope="col">3D Not</UiNode>
                        <UiNode as="th" scope="col">Dental Twin</UiNode>
                    </UiNode></UiNode>
                    <UiNode as="tbody">{filteredPatients.map(patient => {
                        const patientScans = scans.filter(scan => scan.patient_id === patient.id);
                        const patientTeeth = toothStatuses.filter(tooth => tooth.patient_id === patient.id);
                        const patientRecords = dentalRecords.filter(record => record.patient_id === patient.id);
                        const scanIds = new Set(patientScans.map(scan => scan.id));
                        const patientAnnotations = annotations.filter(annotation => scanIds.has(annotation.scan_id));
                        const lastScan = patientScans[0];
                        return <UiNode as="tr" key={patient.id}>
                            <UiNode as="th" scope="row">
                                <UserText>{patient.first_name}</UserText> <UserText>{patient.last_name}</UserText>
                                <UiNode as="small">{patient.external_ref ? <UserText>{patient.external_ref}</UserText> : "Hasta referansı yok"}{patient.demo_mode && <> · Demo</>}</UiNode>
                            </UiNode>
                            <UiNode as="td" className="twin-last-scan">
                                {lastScan ? <>
                                    <UiNode as="time" dateTime={lastScan.captured_at}>{formatDate(lastScan.captured_at, intlLocale())}</UiNode>
                                    <UiNode as="small">{archLabel(lastScan.arch)} · <UserText>{[lastScan.scanner_brand, lastScan.scanner_model].filter(Boolean).join(" ") || uiText("Tarayıcı belirtilmedi")}</UserText></UiNode>
                                </> : "Henüz yok"}
                            </UiNode>
                            <UiNode as="td">{patientScans.length}</UiNode>
                            <UiNode as="td">{patientTeeth.length}</UiNode>
                            <UiNode as="td">{patientRecords.length}</UiNode>
                            <UiNode as="td">{patientAnnotations.length}</UiNode>
                            <UiNode as="td"><Link href={`/scans?patient=${patient.id}`}>Twin Aç →</Link></UiNode>
                        </UiNode>;
                    })}</UiNode>
                </UiNode>
            </UiNode>
            {!filteredPatients.length && <UiNode as="p" role="status" className="checks-hint">Hasta bulunamadı.</UiNode>}
        </UiNode>
    </UiNode>;
}
function formatDate(value: string, localeTag: string = "tr-TR") {
    return new Intl.DateTimeFormat(localeTag, {
        day: "2-digit",
        month: "short",
        year: "numeric",
    }).format(new Date(value));
}
function archLabel(value: string) {
    const labels: Record<string, string> = {
        upper: "Üst ark",
        lower: "Alt ark",
        full: "Tam ark",
        bite: "Kapanış",
        tooth: "Tek diş",
        other: "Diğer",
    };
    return labels[value] ?? value;
}

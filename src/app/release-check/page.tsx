"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import ConnectionStatus from "@/app/ConnectionStatus";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import { DENTAYA_RELEASE } from "@/lib/release";
import { supabase } from "@/lib/supabase";
import "../pilot-check/checks-desktop.css";
import { getActiveMembership } from "@/lib/workspace-membership";
type CheckStatus = "pass" | "warn" | "fail";
type Check = {
    id: string;
    label: string;
    detail: string;
    status: CheckStatus;
};
type ManualGate = {
    id: string;
    title: string;
    detail: string;
};
const MANUAL_GATES: ManualGate[] = [
    { id: "build", title: "Production build", detail: "npm.cmd run build yerel projede hatasız tamamlandı." },
    { id: "clinic-lab", title: "Klinik → Lab pilot akışı", detail: "Klinik vaka oluşturdu, laboratuvar işi gördü ve rol sınırları doğru çalıştı." },
    { id: "scan-cad", title: "Scan + CAD + Review", detail: "STL/PLY içe aktarma, DentAYA Design ve klinik review akışı gerçek pilot senaryoda denendi." },
    { id: "finance", title: "Finans veri sınırı", detail: "Lab maliyeti ile kliniğin hasta fiyatı ayrı kaldı; laboratuvar hasta fiyatını görmedi." },
    { id: "delivery", title: "Kurye / teslimat", detail: "Gönderi oluşturma, durum ilerletme ve teslim kapanışı test edildi." },
    { id: "responsive", title: "Görsel QA", detail: "Lobi, klinik, lab, vaka, AYA, CAD, scan ve ayarlar laptop + dar ekranda kontrol edildi." },
    { id: "staging", title: "Staging smoke test", detail: "Vercel/staging ortamında auth, veri okuma/yazma ve ana rotalar yeniden kontrol edildi." },
];
const GATE_STORAGE_KEY = "dentaya:rc20-manual-gates";
export default function ReleaseCheckPage() {
    const { t: uiText } = useTranslation();
    useDentayaThemeRuntime();
    const [checks, setChecks] = useState<Check[]>([]);
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState(false);
    const [manualDone, setManualDone] = useState<string[]>([]);
    useEffect(() => {
        try {
            const parsed = JSON.parse(window.localStorage.getItem(GATE_STORAGE_KEY) ?? "[]");
            setManualDone(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
        }
        catch {
            setManualDone([]);
        }
    }, []);
    useEffect(() => {
        let active = true;
        async function run() {
            const result: Check[] = [];
            const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
            const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
            const exposedServiceRole = process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY;
            result.push({ id: "env-url", label: "Supabase URL", detail: supabaseUrl ? "Public Supabase URL mevcut." : "NEXT_PUBLIC_SUPABASE_URL eksik.", status: supabaseUrl ? "pass" : "fail" });
            result.push({ id: "env-anon", label: "Supabase client key", detail: anonKey ? "Public anon/publishable key mevcut." : "Supabase public client key eksik.", status: anonKey ? "pass" : "fail" });
            result.push({ id: "service-role", label: "Service-role sızıntısı", detail: exposedServiceRole ? "Kritik: service-role key NEXT_PUBLIC_ değişkeninde görünüyor." : "Client ortamında service-role key görünmüyor.", status: exposedServiceRole ? "fail" : "pass" });
            const online = typeof navigator === "undefined" ? true : navigator.onLine;
            result.push({ id: "network", label: "Ağ", detail: online ? "Tarayıcı çevrimiçi." : "İnternet bağlantısı yok.", status: online ? "pass" : "warn" });
            const webgl = detectWebGl();
            result.push({ id: "webgl", label: "WebGL", detail: webgl ? "3D görüntüleme için WebGL hazır." : "WebGL kullanılamıyor; CAD/scan ekranları çalışmayabilir.", status: webgl ? "pass" : "fail" });
            const ayaStatus = await fetch("/api/ai-assistant", { cache: "no-store" })
                .then(async (response) => response.ok ? await response.json() : { enabled: false, model: null })
                .catch(() => ({ enabled: false, model: null }));
            result.push({ id: "aya", label: "AYA bağlantısı", detail: ayaStatus.enabled ? `Bulut model bağlı · ${ayaStatus.model ?? "model"}` : "Bulut model yapılandırması kapalı. Yerel motor durumu AYA ekranında görülür.", status: "pass" });
            const host = typeof window === "undefined" ? "" : window.location.host;
            result.push({ id: "host", label: "Release host", detail: host || "Host belirlenemedi.", status: host.includes("localhost") || host.includes("127.0.0.1") ? "warn" : "pass" });
            const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
            const user = sessionData.session?.user;
            result.push({ id: "auth", label: "Oturum", detail: user ? `Oturum aktif · ${user.email ?? user.id}` : sessionError ? sessionError.message : "Aktif oturum yok.", status: user ? "pass" : "warn" });
            if (user) {
                const { data: membership, error: membershipError } = await getActiveMembership(user.id);
                result.push({ id: "membership", label: "Aktif üyelik", detail: membership ? `${membership.role} rolü aktif.` : membershipError ? membershipError.message : "Aktif kurum üyeliği yok.", status: membership ? "pass" : "warn" });
                if (membership) {
                    const { data: org, error: orgError } = await supabase
                        .from("organizations")
                        .select("id,name,org_type,demo_mode")
                        .eq("id", membership.organization_id)
                        .maybeSingle();
                    result.push({ id: "organization", label: "Çalışma alanı", detail: org ? `${org.name} · ${org.org_type}${org.demo_mode ? " · sentetik demo" : ""}` : orgError ? orgError.message : "Kurum okunamadı.", status: org ? "pass" : "fail" });
                    const moduleChecks = await Promise.all([
                        tableAccess("cases", "Vakalar"),
                        tableAccess("scan_sessions", "Tarama kayıtları"),
                        tableAccess("design_projects", "DentAYA Design"),
                        tableAccess("case_design_reviews", "Tasarım review"),
                        tableAccess("lab_case_quotes", "Lab fiyatları"),
                        tableAccess("shipments", "Lojistik"),
                        tableAccess("ai_sessions", "AYA geçmişi"),
                    ]);
                    result.push(...moduleChecks);
                }
            }
            if (active) {
                setChecks(result);
                setLoading(false);
            }
        }
        void run();
        return () => { active = false; };
    }, []);
    const blockers = useMemo(() => checks.filter((item) => item.status === "fail"), [checks]);
    const warnings = useMemo(() => checks.filter((item) => item.status === "warn"), [checks]);
    const manualMissing = MANUAL_GATES.filter((gate) => !manualDone.includes(gate.id));
    const automaticPass = !loading && blockers.length === 0;
    const freezeReady = automaticPass && manualMissing.length === 0;
    function toggleGate(id: string) {
        const next = manualDone.includes(id) ? manualDone.filter((item) => item !== id) : [...manualDone, id];
        setManualDone(next);
        try {
            window.localStorage.setItem(GATE_STORAGE_KEY, JSON.stringify(next));
        }
        catch { /* local sign-off only */ }
    }
    async function copyReport() {
        const report = [
            `DentAYA ${DENTAYA_RELEASE.version}`,
            `Channel: ${DENTAYA_RELEASE.channel}`,
            `Target: ${DENTAYA_RELEASE.targetLabel}`,
            `Automatic blockers: ${blockers.length}`,
            `Warnings: ${warnings.length}`,
            `Manual gates: ${MANUAL_GATES.length - manualMissing.length}/${MANUAL_GATES.length}`,
            ...checks.map((item) => `${item.status.toUpperCase()} · ${item.label} · ${item.detail}`),
            ...MANUAL_GATES.map((gate) => `${manualDone.includes(gate.id) ? "DONE" : "OPEN"} · ${gate.title}`),
        ].join("\n");
        try {
            await navigator.clipboard.writeText(report);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        }
        catch {
            setCopied(false);
        }
    }
    return <UiNode as="main" className="dentaya-checks release-checks">
        <ConnectionStatus />
        <UiNode as="header" className="checks-header">
            <UiNode as="h1">RC Kontrolü</UiNode>
            <UiNode as="div" className="checks-actions">
                <Link href="/pilot-check">Sistem Kontrolü</Link>
                <Link href="/pilot-flow">Pilot Akışı</Link>
                <UiNode as="button" type="button" disabled={loading} onClick={() => void copyReport()}>{copied ? "Kopyalandı" : "Raporu Kopyala"}</UiNode>
            </UiNode>
        </UiNode>
        <UiNode as="div" className="checks-release-status" role="status">
            <UiNode as="strong">{loading ? "Kontroller çalışıyor…" : freezeReady ? "Üretim adayı için tüm kapılar işaretlendi." : "Üretim onayı öncesi açık işler var."}</UiNode>
            <UiNode as="span">{DENTAYA_RELEASE.buildLabel} · {DENTAYA_RELEASE.version} · {DENTAYA_RELEASE.channel}</UiNode>
            <UiNode as="span"><UiNode as="span">Bloker</UiNode> {blockers.length} · <UiNode as="span">Uyarı</UiNode> {warnings.length}</UiNode>
        </UiNode>
        <UiNode as="div" className="checks-split">
            <UiNode as="section" className="checks-pane" aria-busy={loading}>
                <UiNode as="div" className="checks-table-scroll">
                    <UiNode as="table" className="checks-table">
                        <UiNode as="caption">Otomatik Kontrol</UiNode>
                        <UiNode as="thead"><UiNode as="tr">
                            <UiNode as="th" scope="col">Kontrol</UiNode>
                            <UiNode as="th" scope="col">Sonuç</UiNode>
                            <UiNode as="th" scope="col">Ayrıntılar</UiNode>
                        </UiNode></UiNode>
                        <UiNode as="tbody">{checks.map(item => <CheckRow key={item.id} item={item}/>)}</UiNode>
                    </UiNode>
                </UiNode>
                {!checks.length && loading && <UiNode as="p" className="checks-hint">Kontroller hazırlanıyor…</UiNode>}
            </UiNode>
            <UiNode as="section" className="checks-pane checks-manual">
                <UiNode as="header">
                    <UiNode as="h2">Manuel kabul kapıları</UiNode>
                    <UiNode as="span">{MANUAL_GATES.length - manualMissing.length}/{MANUAL_GATES.length}</UiNode>
                </UiNode>
                <UiNode as="p" className="checks-hint">Bunları yalnız gerçekten test ettikten sonra işaretle.</UiNode>
                {MANUAL_GATES.map(gate => <UiNode as="label" key={gate.id} className="checks-gate">
                    <UiNode as="input" type="checkbox" checked={manualDone.includes(gate.id)} onChange={() => toggleGate(gate.id)}/>
                    <UiNode as="span"><UiNode as="strong">{gate.title}</UiNode><UiNode as="small">{gate.detail}</UiNode></UiNode>
                </UiNode>)}
            </UiNode>
        </UiNode>
        <UiNode as="nav" className="checks-actions checks-footer" aria-label="Genel yardım">
            <Link href="/start">Öğrenim Rehberi</Link>
            <Link href="/settings">{uiText("Ayarlar")}</Link>
        </UiNode>
    </UiNode>;
}
async function tableAccess(table: string, label: string): Promise<Check> {
    const { error } = await supabase.from(table).select("id", { head: true, count: "exact" }).limit(1);
    return { id: `table-${table}`, label, detail: error ? `Erişim kontrolü: ${error.message}` : "RLS kapsamındaki okuma sorgusu çalıştı.", status: error ? "warn" : "pass" };
}
function detectWebGl() {
    try {
        const canvas = document.createElement("canvas");
        return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
    }
    catch {
        return false;
    }
}
function CheckRow({ item }: { item: Check }) {
    return <UiNode as="tr">
        <UiNode as="th" scope="row">{item.label}</UiNode>
        <UiNode as="td" className="checks-outcome" data-status={item.status}>{item.status === "pass" ? "Başarılı" : item.status === "warn" ? "Uyarı" : "Başarısız"}</UiNode>
        <UiNode as="td">{item.detail}</UiNode>
    </UiNode>;
}

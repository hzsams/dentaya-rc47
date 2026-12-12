"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useEffect, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { supabase } from "@/lib/supabase";
import { getActiveMembership } from "@/lib/workspace-membership";
import { useDentayaThemeRuntime } from "@/app/dentaya-theme";
import ConnectionStatus from "@/app/ConnectionStatus";
import UiMessage from "@/lib/i18n/UiMessage";
import "./checks-desktop.css";
import { memberRoleLabel } from "@/lib/display-labels";
type Check = {
    label: string;
    detail: string;
    ok: boolean | null;
    required?: boolean;
    values?: string[];
    userValues?: number[];
};
export default function PilotCheckPage() {
    useDentayaThemeRuntime();
    const [checks, setChecks] = useState<Check[]>([]);
    const [running, setRunning] = useState(true);
    async function run() {
        setRunning(true);
        const next: Check[] = [];
        try {
        next.push({ label: "Tarayıcı bağlantısı", detail: navigator.onLine ? "Çevrimiçi" : "Çevrimdışı", ok: navigator.onLine });
        const canvas = document.createElement("canvas");
        const webgl = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
        next.push({ label: "3D / WebGL", detail: webgl ? "Tarayıcı 3D görüntülemeyi destekliyor" : "WebGL kullanılamıyor", ok: webgl });
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        const user = sessionData.session?.user;
        const accessToken = sessionData.session?.access_token;
        next.push({ label: "Oturum", detail: user ? "Giriş aktif" : "Oturum yok", ok: Boolean(user) && !sessionError });
        try {
            const healthResponse = await fetch("/api/health", { cache: "no-store", headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
            const health = await healthResponse.json() as {
                status?: string;
                checks?: {
                    supabase?: boolean;
                    mapsEmbed?: boolean;
                    mapsGeocoding?: boolean;
                    mapsRoutes?: boolean;
                };
            };
            next.push({ label: "Sunucu yapılandırması", detail: health.status === "ready" ? "Zorunlu production servisleri hazır" : "Eksik production ortam değişkeni var", ok: health.status === "ready" });
            if (health.checks) {
                next.push({ label: "Google Maps", detail: health.checks.mapsRoutes && health.checks.mapsGeocoding ? "Routes + Geocoding hazır" : "Routes veya Geocoding anahtarı eksik", ok: Boolean(health.checks.mapsRoutes && health.checks.mapsGeocoding), required:false });
                next.push({ label: "Harita görünümü", detail: health.checks.mapsEmbed ? "Embed anahtarı hazır" : "Embed anahtarı yok; fallback görünüm kullanılır", ok: health.checks.mapsEmbed ?? false, required:false });
            }
            else {
                next.push({ label: "Sunucu ayrıntıları", detail: "Ayrıntılı health bilgisi yalnız doğrulanmış oturumlara açılır.", ok: Boolean(user) });
            }
        }
        catch {
            next.push({ label: "Sunucu sağlık kontrolü", detail: "/api/health yanıt vermedi", ok: false });
        }
        if (user) {
            const { data: membership, error: membershipError } = await getActiveMembership(user.id);
            next.push({ label: "Kurum üyeliği", detail: membership ? "Aktif rol: {0}" : "Aktif üyelik yok", values:membership ? [memberRoleLabel(membership.role)] : undefined, ok: Boolean(membership) && !membershipError });
            if (membership) {
                const { data: org, error: orgError } = await supabase.from("organizations").select("name,org_type").eq("id", membership.organization_id).maybeSingle();
                next.push({ label: "Kurum erişimi", detail: org ? "{0} · {1}" : "Kurum okunamadı", values:org ? [org.name,org.org_type === "clinic" ? "Klinik" : org.org_type === "laboratory" ? "Laboratuvar" : "Kurye"]:undefined, userValues:[0], ok: Boolean(org) && !orgError });
                const { error: notificationError } = await supabase.from("notifications").select("id", { head: true, count: "exact" }).eq("organization_id", membership.organization_id);
                next.push({ label: "Veritabanı / RLS", detail: notificationError ? "Yetkili sorgu başarısız" : "Yetkili sorgu başarılı", ok: !notificationError });
            }
        }
        } catch {
            next.push({label:"Oturum ve kurum bağlantısı",detail:"Bağlantı kurulamadı. Yeniden deneyin.",ok:false});
        } finally {
            setChecks(next);
            setRunning(false);
        }
    }
    useEffect(() => { void run(); }, []);
    const requiredChecks = checks.filter(x => x.required !== false);
    const passed = requiredChecks.filter(x => x.ok === true).length;
    return <UiNode as="main" className="dentaya-checks system-checks">
        <ConnectionStatus />
        <UiNode as="header" className="checks-header">
            <UiNode as="h1">Sistem Kontrolü</UiNode>
            <UiNode as="div" className="checks-actions">
                <Link href="/pilot-flow">Pilot Akışını Aç</Link>
                <UiNode as="button" type="button" onClick={() => void run()} disabled={running}>{running ? "Kontrol Ediliyor…" : "Tekrar Kontrol Et"}</UiNode>
            </UiNode>
        </UiNode>
        <UiNode as="section" className="checks-pane" aria-busy={running}>
            <UiNode as="div" className="checks-table-scroll">
                <UiNode as="table" className="checks-table">
                    <UiNode as="caption" aria-live="polite">
                        {running ? "Kontroller hazırlanıyor…" : <>{passed}/{requiredChecks.length} <UiNode as="span">kontrol başarılı</UiNode></>}
                    </UiNode>
                    <UiNode as="thead"><UiNode as="tr">
                        <UiNode as="th" scope="col">Kontrol</UiNode>
                        <UiNode as="th" scope="col">Sonuç</UiNode>
                        <UiNode as="th" scope="col">Ayrıntılar</UiNode>
                    </UiNode></UiNode>
                    <UiNode as="tbody">{checks.map(item => {
                        const status = item.ok === true ? "pass" : item.ok === null || item.required === false ? "warn" : "fail";
                        return <UiNode as="tr" key={item.label}>
                            <UiNode as="th" scope="row">{item.label}</UiNode>
                            <UiNode as="td" className="checks-outcome" data-status={status}>
                                {item.ok === true ? "Başarılı" : item.ok === null ? "Bekliyor" : item.required === false ? "İsteğe bağlı" : "Başarısız"}
                            </UiNode>
                            <UiNode as="td">{item.values ? <UiMessage source={item.detail} values={item.values} userValues={item.userValues ?? []}/> : item.detail}</UiNode>
                        </UiNode>;
                    })}</UiNode>
                </UiNode>
            </UiNode>
        </UiNode>
    </UiNode>;
}

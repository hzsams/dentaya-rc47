"use client";
import UiMessage from '@/lib/i18n/UiMessage';
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect, useState } from "react";
import Link from "@/lib/i18n/UiLink";
import { useRouter } from "next/navigation";
import DentayaIcon from "@/app/DentayaIcon";
import WorkspaceLauncher from "@/app/WorkspaceLauncher";
import "./guide.css";
import { useWorkspaceSession } from "@/app/WorkspaceSession";
import { workspacePolicy, type Workspace } from "@/lib/workspace-membership";
import { workspaceText } from "@/lib/i18n/workspace-rc64";
import { canAccessWorkspaceRoute } from "../../../electron/workspace-policy.cjs";
type OrgType = Workspace['type'];
type GuideStep = {
    id: string;
    title: string;
    text: string;
    href: string;
    action: string;
};
const GUIDE: Record<OrgType, GuideStep[]> = {
    clinic: [
        { id: "patient", title: "Hastayı oluştur", text: "Hasta profilini yalnız gerekli kimlik ve iletişim bilgileriyle oluştur; klinik veriyi doğru hastaya bağla.", href: "/patients", action: "Hastaları Aç" },
        { id: "scan", title: "Taramayı bağla", text: "STL/PLY dosyasını Tarama Stüdyosu'ndan içe aktar; mesh sinyallerini kontrol et ve doğru hasta/vakaya bağla.", href: "/scan-studio", action: "Tarama Stüdyosu" },
        { id: "case", title: "Vakayı oluştur", text: "FDI, materyal, renk, termin ve laboratuvar bağlamını Vakalar ekranında tamamla.", href: "/cases", action: "Vakaları Aç" },
        { id: "message", title: "Teknik iletişimi kur", text: "Vaka bağlamındaki mesajları kullan; dosya ve kararların dağılmasını önle.", href: "/messages", action: "Mesajları Aç" },
        { id: "review", title: "Tasarımı incele", text: "Laboratuvarın gönderdiği CAD versiyonunu vaka ekranından incele; onay veya revizyon ver.", href: "/cases", action: "Onay Akışı" },
        { id: "finance", title: "Fiyat ve teslimatı kapat", text: "Hasta fiyatı, ödeme durumu ve fiziksel teslimat adımlarını ilgili modüllerden takip et.", href: "/finance", action: "Finansı Aç" },
    ],
    laboratory: [
        { id: "case", title: "Yeni işi kontrol et", text: "Atanan vakayı Vakalar ekranında aç; diş, materyal, renk, termin ve dosya bilgisini doğrula.", href: "/cases", action: "Vakaları Aç" },
        { id: "scan", title: "Tarama verisini hazırla", text: "Model/preparasyon taramasını Tarama Stüdyosu'nda bağla ve mesh sinyallerini kontrol et.", href: "/scan-studio", action: "Lab Tarama" },
        { id: "cad", title: "DentAYA Design'a geç", text: "Kaynak taramayı seç; margin, insertion axis, anatomy, contact ve review adımlarını sırayla tamamla.", href: "/design", action: "CAD'i Aç" },
        { id: "review", title: "Kliniğe gönder", text: "Tasarım versiyonunu review'a gönder. Klinik onayı gelmeden üretim tamamlandı kabul edilmez.", href: "/design", action: "Review Akışı" },
        { id: "production", title: "Üretim ve QC", text: "Onaylanan işi üretim ve kalite kontrol aşamalarında ilerlet; durum değişikliklerini vaka ekranında tut.", href: "/cases", action: "Üretim Akışı" },
        { id: "delivery", title: "Teslimatı başlat", text: "Hazır işi lojistik modülünden kurye/teslimat sürecine geçir.", href: "/logistics", action: "Lojistiği Aç" },
    ],
    academic: [
        { id: "education", title: "Ana Sayfa", text: "Akademik Ana Sayfa üzerinden eğitim vakalarına ulaş.", href: "/academic", action: "Ana Sayfa" },
        { id: "training", title: "Eğitim", text: "Restorasyon senaryolarını eğitim vakaları üzerinden incele.", href: "/training", action: "Demo ve eğitim" },
        { id: "community", title: "Forum", text: "Forumda dental eğitim ve mesleki tartışmaları takip et.", href: "/community", action: "Forum" },
    ],
    courier: [
        { id: "task", title: "Görevi aç", text: "Atanan alım veya teslimat görevini Canlı Takip ekranında görüntüle.", href: "/logistics", action: "Canlı Takip" },
        { id: "status", title: "Durumu güncelle", text: "Alım, yolda ve teslim durumlarını yalnızca gerçek fiziksel hareket olduğunda güncelle.", href: "/logistics", action: "Gönderileri Aç" },
        { id: "notifications", title: "Bildirimleri kontrol et", text: "Yeni görev veya değişiklikleri Bildirim Merkezi'nden takip et.", href: "/notifications", action: "Bildirimler" },
    ],
};
const progressKey = (role: OrgType) => `dentaya:learning-progress:${role}`;
export default function StartPage() {
    const { t: uiText } = useTranslation();
    const router = useRouter();
    const { ready, userId, workspace, error, reload } = useWorkspaceSession();
    useEffect(() => {
        if (ready && !workspace && !error) router.replace(userId ? "/workspace-entry" : "/login");
    }, [ready, workspace, error, userId, router]);
    if (error) return <UiNode as="main" className="start-guide"><UiNode as="p" role="alert">{uiText("Kurum bilgisi alınamadı.")}</UiNode><UiNode as="button" type="button" onClick={reload}>{uiText("Tekrar dene")}</UiNode></UiNode>;
    if (!workspace) return <UiNode as="main" className="start-guide" aria-busy="true"><UiNode as="p" role="status">{uiText("Hazırlanıyor…")}</UiNode></UiNode>;
    return <WorkspaceGuide key={`${workspace.userId}:${workspace.id}`} workspace={workspace}/>;
}

function WorkspaceGuide({ workspace }: { workspace: Workspace }) {
    const { locale } = useTranslation();
    const copy = workspaceText(locale);
    const { type } = workspace;
    const [completed, setCompleted] = useState<string[]>([]);
    useEffect(() => {
        try {
            const parsed = JSON.parse(window.localStorage.getItem(progressKey(type)) ?? "[]");
            setCompleted(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
        }
        catch {
            setCompleted([]);
        }
    }, [type]);
    const allows = (href: string) => canAccessWorkspaceRoute(workspace, href);
    const steps = GUIDE[type].filter(step => allows(step.href));
    const learnedCount = steps.filter((step) => completed.includes(step.id)).length;
    const learnedPercent = steps.length ? Math.round((learnedCount / steps.length) * 100) : 0;
    function persist(next: string[]) {
        setCompleted(next);
        try {
            window.localStorage.setItem(progressKey(type), JSON.stringify(next));
        }
        catch { /* local progress is optional */ }
    }
    function toggleStep(id: string) {
        persist(completed.includes(id) ? completed.filter((item) => item !== id) : [...completed, id]);
    }
    function resetProgress() { persist([]); }
    return <UiNode as="main" className="start-guide">
        <UiNode as="header" className="start-guide-toolbar">
            <UiNode as="h1"><DentayaIcon name="guide" size={17}/>Başlangıç rehberi</UiNode>
            <UiNode as="div" className="start-guide-actions"><WorkspaceLauncher/><Link href={workspacePolicy[type].home}>Ana Sayfa</Link></UiNode>
        </UiNode>
        <UiNode as="div" className="start-guide-layout">
            <UiNode as="section" aria-labelledby="start-guide-steps" className="start-guide-steps">
                <UiNode as="header"><UiNode as="h2" id="start-guide-steps"><UiMessage source="{0} başlangıç yolu" values={[copy[type]]}/></UiNode></UiNode>
                <UiNode as="ol">
                    {steps.map(step => {
                        const done = completed.includes(step.id);
                        return <UiNode as="li" key={step.id} data-done={done}>
                            <UiNode as="div"><UiNode as="h3">{step.title}</UiNode><UiNode as="p">{step.text}</UiNode></UiNode>
                            <Link href={step.href}>{step.action}</Link>
                            <UiNode as="label" className="start-guide-check"><UiNode as="input" type="checkbox" checked={done} onChange={() => toggleStep(step.id)}/>Öğrenildi</UiNode>
                        </UiNode>;
                    })}
                </UiNode>
            </UiNode>
            <UiNode as="aside" className="start-guide-progress" aria-labelledby="start-guide-progress">
                <UiNode as="h2" id="start-guide-progress">Öğrenim İlerlemesi</UiNode>
                <UiNode as="p"><UiMessage source="{0}/{1} adım tamamlandı" values={[learnedCount,steps.length]} userValues={[0,1]}/></UiNode>
                <UiNode as="progress" aria-labelledby="start-guide-progress" value={learnedPercent} max={100}/>
                <UiNode as="button" type="button" onClick={resetProgress} disabled={!completed.length}>İlerlemeyi Sıfırla</UiNode>
            </UiNode>
        </UiNode>
    </UiNode>;
}

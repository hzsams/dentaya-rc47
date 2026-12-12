"use client";
import UserText from "@/lib/i18n/UserText";
import { useTranslation } from '@/lib/i18n';
import UiNode from "@/lib/i18n/UiNode";
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from "@/lib/i18n/UiLink";
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import "./training-workbench.css";
import { TRAINING_CASES } from '@/lib/training-cases';
const ScanViewer = dynamic(() => import('./ScanViewer'), { ssr: false, loading: () => <UiNode as="p">Görüntüleyici hazırlanıyor…</UiNode> });
export default function TrainingPage() {
    const { t: uiText, locale } = useTranslation();
    const copy = workspaceText(locale);
    const [id, setId] = useState(TRAINING_CASES[0].id), [checks, setChecks] = useState<string[]>([]), [message, setMessage] = useState('');
    const item = TRAINING_CASES.find(c => c.id === id)!;
    useEffect(() => {
        const requested = new URLSearchParams(window.location.search).get('case');
        if (TRAINING_CASES.some(c => c.id === requested))
            setId(requested!);
        try {
            const saved = JSON.parse(localStorage.getItem('dentaya:training-checks') ?? '[]');
            if (Array.isArray(saved))
                setChecks(saved.filter(v => typeof v === 'string'));
        }
        catch { }
    }, []);
    function toggle(key: string) {
        const next = checks.includes(key) ? checks.filter(k => k !== key) : [...checks, key];
        setChecks(next);
        try {
            localStorage.setItem('dentaya:training-checks', JSON.stringify(next));
        }
        catch {
            setMessage('Kontrol işaretleri bu cihazda kaydedilemedi.');
        }
    }
    const checkedCount = item.checks.filter((_, index) => checks.includes(item.id + ':' + index)).length;
    return <UiNode as="main" className="training-page training-workbench">
        <UiNode as="header" className="training-heading">
            <UiNode as="h1">Eğitim ve demo</UiNode>
            <Link href="/demo" translateChildren={false}>{copy.localStart}</Link>
        </UiNode>
        {message && <UiNode as="p" role="status" className="training-notice">{message}</UiNode>}
        <UiNode as="div" className="training-layout">
            <UiNode as="nav" aria-label="Demo senaryolar">
                <UiNode as="h2">Demo senaryolar</UiNode>
                {TRAINING_CASES.map(c => <UiNode as="button" key={c.id} aria-pressed={c.id === id} onClick={() => setId(c.id)}>
                    <UiNode as="strong">{uiText(c.title)}</UiNode>
                    <UiNode as="span">{c.id} · {c.scan ? 'Gerçek STL' : 'Tarama bekliyor'}</UiNode>
                </UiNode>)}
            </UiNode>
            <UiNode as="section" className="training-document" aria-labelledby="training-document-title">
                <UiNode as="header">
                    <UiNode as="div">
                        <UiNode as="span"><UserText>{item.name}</UserText> · {item.id}</UiNode>
                        <UiNode as="h2" id="training-document-title">{item.title}</UiNode>
                    </UiNode>
                    {item.scan && <UiNode as="div" className="training-links">
                        <UiNode as="a" download href={`/training-scans/${item.scan}.stl`}>Orijinal STL’yi indir</UiNode>
                        <UiNode as="a" download href={`/training-scans/${item.scan}.json`}>Kaynak bölge etiketleri</UiNode>
                    </UiNode>}
                </UiNode>
                {item.scan
                    ? <ScanViewer key={item.id} arch={item.arch} path={`/training-scans/${item.scan}.stl`}/>
                    : <UiNode as="div" className="training-missing">
                        <UiNode as="h3">Uygun tarama dosyası henüz yok</UiNode>
                    </UiNode>}
                {item.scan && <UiNode as="footer" className="training-source">
                    ProsthoObjects3D · Tehran University of Medical Sciences · Kaynak #{item.scan}.
                    <UiNode as="a" href="https://doi.org/10.5281/zenodo.18488594" target="_blank" rel="noreferrer">Veri seti</UiNode> ·
                    <UiNode as="a" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</UiNode>
                </UiNode>}
            </UiNode>
            <UiNode as="aside" className="training-inspector">
                <UiNode as="section" className="training-brief">
                    <UiNode as="h2">Vaka bilgileri</UiNode>
                    <UiNode as="p">{item.description}</UiNode>
                    <UiNode as="p">FDI: {item.teeth.join(', ') || 'Dişsiz üst çene senaryosu'}</UiNode>
                </UiNode>
                <UiNode as="section" className="training-checks">
                    <UiNode as="header">
                        <UiNode as="h2">Manuel çalışma kartı</UiNode>
                        <UiNode as="span">{checkedCount} / {item.checks.length}</UiNode>
                    </UiNode>
                    {item.checks.map((text, i) => <UiNode as="label" key={text}>
                        <UiNode as="input" type="checkbox" checked={checks.includes(item.id + ':' + i)} onChange={() => toggle(item.id + ':' + i)}/>
                        {text}
                    </UiNode>)}
                    <UiNode as="small">İşaretler bu cihazda tutulur. Klinik onay veya üretim doğrulaması değildir.</UiNode>
                </UiNode>
                <UiNode as="p" translateChildren={false}>{copy.trainingScanInfo}</UiNode>
            </UiNode>
        </UiNode>
    </UiNode>;
}

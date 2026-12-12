'use client';

import {useState} from 'react';
import UiNode from '@/lib/i18n/UiNode';
import {
    DEFAULT_AYA_OPTIONS,
    useAyaState,
    saveAyaOptions,
    clearAyaSessions,
    type AyaOptions,
} from '@/lib/aya-local-state';

const switches = [
    ['useKnowledge', 'DentAYA kullanım belgelerini modele ver'],
    ['useNote', 'Çalışma notunu yanıta dahil et'],
    ['saveHistory', 'Sohbet geçmişini bu cihazda sakla'],
    ['enterSends', 'Enter ile gönder'],
] as const;

export default function AyaPreferencesPanel({showTitle = true}: {showTitle?: boolean}) {
    const {options, sessions} = useAyaState();
    const [message, setMessage] = useState('');
    function update(patch: Partial<AyaOptions>) {
        setMessage(saveAyaOptions(patch) ? 'AYA tercihleri kaydedildi.' : 'Tercihler kaydedilemedi.');
    }

    return (
        <UiNode as="section" className="experience-settings aya-preferences-panel">
            {showTitle && <UiNode as="h3">AYA çalışma tercihleri</UiNode>}
            <UiNode as="div" className="experience-fields">
                <UiNode as="label">
                    Çalışma rolü
                    <UiNode as="select" value={options.role} onChange={event=>update({role: event.target.value as AyaOptions['role']})}>
                        <UiNode as="option" value="general">Genel</UiNode>
                        <UiNode as="option" value="clinic">Klinik</UiNode>
                        <UiNode as="option" value="lab">Laboratuvar</UiNode>
                    </UiNode>
                </UiNode>
                <UiNode as="label">
                    Yanıt biçimi
                    <UiNode as="select" value={options.style} onChange={event=>update({style: event.target.value as AyaOptions['style']})}>
                        <UiNode as="option" value="concise">Kısa ve doğrudan</UiNode>
                        <UiNode as="option" value="explained">Açıklamalı</UiNode>
                        <UiNode as="option" value="checklist">Kontrol listesi</UiNode>
                    </UiNode>
                </UiNode>
                <UiNode as="label">
                    Yanıt üst sınırı
                    <UiNode as="select" value={options.maxTokens} onChange={event=>update({maxTokens: Number(event.target.value) as AyaOptions['maxTokens']})}>
                        {[512, 1024, 1536, 2048].map(tokens=><UiNode as="option" key={tokens} value={tokens}>{tokens} token</UiNode>)}
                    </UiNode>
                </UiNode>
                <UiNode as="label">
                    Yanıt çeşitliliği · {options.creativity.toFixed(1)}
                    <UiNode as="input" type="range" min="0" max="0.8" step="0.1" value={options.creativity} onChange={event=>update({creativity: Number(event.target.value)})}/>
                </UiNode>
            </UiNode>
            <UiNode as="div" className="aya-preference-switches">
                {switches.map(([key,label])=>(
                    <UiNode as="label" key={key}>
                        <UiNode as="input" type="checkbox" checked={options[key]} onChange={event=>update({[key]: event.target.checked})}/>
                        {label}
                    </UiNode>
                ))}
            </UiNode>
            <UiNode as="label" className="aya-preference-note">
                Çalışma notu
                <UiNode as="textarea" aria-label="AYA çalışma notu" rows={4} maxLength={1500} value={options.note} onChange={event=>update({note: event.target.value})}/>
            </UiNode>
            <UiNode as="p">Not yalnız dahil et seçeneği açıkken modele verilir. Geçmiş varsayılan kapalıdır; açılırsa bu cihazda saklanır, şifreli kasa değildir. Saklamayı kapatmak arşivi siler.</UiNode>
            <UiNode as="div" className="aya-preference-actions">
                <UiNode as="button" type="button" onClick={()=>update(DEFAULT_AYA_OPTIONS)}>AYA tercihlerini sıfırla</UiNode>
                <UiNode as="button" type="button" disabled={!sessions.length} onClick={()=>setMessage(clearAyaSessions() ? 'Sohbetler silindi.' : 'Silinemedi.')}>Saklanan sohbetleri sil</UiNode>
            </UiNode>
            <UiNode as="p" className="aya-preference-status" role="status">{message}</UiNode>
        </UiNode>
    );
}

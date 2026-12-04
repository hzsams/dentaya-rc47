'use client';
import UiNode from '@/lib/i18n/UiNode';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '@/lib/i18n';
import { ayaInspectorText, ayaModelCenterText } from '@/lib/i18n/aya-setup';
import { ayaSetupError } from '@/lib/aya-setup-status';
import { createAyaStatusRefreshGate, selectAyaModel } from '@/lib/aya-ui-state';
import AyaEngineSetup from './AyaEngineSetup';

type LocalStatus = Awaited<ReturnType<NonNullable<NonNullable<Window['dentayaDesktop']>['localAyaStatus']>>>;
const emptyStatus: LocalStatus = {ok:false, models:[], progress:{running:false,status:'',completed:0,total:0}};
const modelPreferenceKey = 'dentaya:aya-local-model';

export default function AyaModelCenterSettings() {
    const { locale } = useTranslation();
    const center = ayaModelCenterText(locale);
    const [desktop, setDesktop] = useState<boolean|null>(null);
    const [checking, setChecking] = useState(false);
    const [status, setStatus] = useState(emptyStatus);
    const [model, setModel] = useState('');
    const [error, setError] = useState('');
    const gate = useRef(createAyaStatusRefreshGate());
    const refresh = useCallback(async () => {
        const readStatus = window.dentayaDesktop?.localAyaStatus;
        if (!readStatus) return;
        const request = gate.current.begin();
        setChecking(true);
        try {
            const current = await readStatus();
            if (!gate.current.isCurrent(request)) return;
            setStatus(current);
            let preferred = '';
            try { preferred = localStorage.getItem(modelPreferenceKey) ?? ''; } catch {}
            setModel(previous => selectAyaModel(previous, current.models, preferred));
        } catch {
            if (gate.current.isCurrent(request)) throw Error('AYA_STATUS_FAILED');
        } finally {
            if (gate.current.isCurrent(request)) setChecking(false);
        }
    }, []);
    useEffect(() => {
        const requests = gate.current;
        setDesktop(Boolean(window.dentayaDesktop?.localAyaStatus));
        void refresh().catch(() => setError(ayaSetupError(undefined, locale)));
        return () => { requests.invalidate(); };
    }, [locale, refresh]);
    const transferRunning = status.progress.running || Boolean(status.ollama?.progress.running);
    useEffect(() => {
        if (!transferRunning && status.error !== 'LOCAL_BUSY') return;
        const timer = window.setInterval(() => { void refresh().catch(() => setError(ayaSetupError(undefined, locale))); }, 1500);
        return () => { window.clearInterval(timer); };
    }, [locale, refresh, status.error, transferRunning]);
    function choose(next: string) {
        try {
            localStorage.setItem(modelPreferenceKey, next);
            setModel(next);
            setError('');
        } catch { setError(center.saveModelError); }
    }
    return <UiNode as="div" translateChildren={false} className="aya-settings-model-center">
        {desktop===false ? <UiNode as="section" translateChildren={false}>
            <UiNode as="h3" translateChildren={false}>{ayaInspectorText(locale).title}</UiNode>
            <UiNode as="p" translateChildren={false}>{center.desktopOnly}</UiNode>
        </UiNode> : desktop && <AyaEngineSetup
            status={status}
            model={model}
            checking={checking}
            busy={status.error==='LOCAL_BUSY'&&!transferRunning}
            onChoose={choose}
            onRefresh={refresh}
            onError={setError}
        />}
        {error && <UiNode as="p" translateChildren={false} role="alert">{error}</UiNode>}
    </UiNode>;
}

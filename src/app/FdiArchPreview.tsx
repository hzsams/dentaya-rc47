'use client';
import UiNode from '@/lib/i18n/UiNode';

import dynamic from 'next/dynamic';
import { useLayoutEffect, useRef } from 'react';
import { useToothAppearance } from '@/lib/tooth-appearance';
import { ALL_TEETH, EMPTY_TOOTH_PLAN } from '@/lib/tooth-plan';
import { useTranslation } from '@/lib/i18n';
import './fdi-arch-preview.css';

const ToothAnatomyView = dynamic(() => import('./ToothAnatomyView'), { ssr: false });
const ignore = () => {};

// Use the same mesh, camera and tooth material preferences as the case form.
// Keep the 3D viewport and its projected labels on a common coordinate system.
function ArchModel({ selected }: { selected: string[] }) {
    const appearance = useToothAppearance();
    const viewport = useRef<HTMLDivElement>(null);
    const { t } = useTranslation();

    useLayoutEffect(() => {
        const host = viewport.current;
        if (!host) return;
        const fit = () => host.style.setProperty('--arch-scale', String(host.clientWidth / 440));
        const observer = new ResizeObserver(fit);
        fit();
        observer.observe(host);
        return () => observer.disconnect();
    }, []);

    return <UiNode as="div" ref={viewport} className="fdi-arch-preview" data-tooth-style={appearance.style}
        aria-label={t('DAİMİ DİŞLER · FDI') + ' · ' + selected.join(', ')} role="group" dir="ltr">
        <ToothAnatomyView appearance={appearance} view="occlusal" selected={selected}
            plan={EMPTY_TOOTH_PLAN} onTooth={ignore} onLink={ignore} disabled preview/>
    </UiNode>;
}

export default function FdiArchPreview({ codes }: { codes?: readonly string[] | null }) {
    // The case form's atlas represents permanent teeth only. Retain every FDI
    // in the record text; do not relabel a primary tooth as a permanent one.
    const selected = ALL_TEETH.filter(code => codes?.includes(code));
    return selected.length ? <ArchModel selected={selected}/> : null;
}

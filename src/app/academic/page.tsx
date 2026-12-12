'use client';

import { useState } from 'react';
import UiNode from '@/lib/i18n/UiNode';
import Link from '@/lib/i18n/UiLink';
import UserText from '@/lib/i18n/UserText';
import { useTranslation } from '@/lib/i18n';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { useWorkspaceSession } from '@/app/WorkspaceSession';
import { TRAINING_CASES } from '@/lib/training-cases';
import DentayaIcon from '@/app/DentayaIcon';
import './academic-workspace.css';

const format = { tooth: 'FDI', file: 'STL' };

export default function AcademicHome() {
    const { locale, t } = useTranslation();
    const copy = workspaceText(locale);
    const { workspace } = useWorkspaceSession();
    const [selected, setSelected] = useState(TRAINING_CASES[0]);
    const tr = locale === 'tr';
    const labels = tr ? {
        exercise: 'Eğitim vakaları', ref: 'Dosya', arch: 'Çene', upper: 'Üst', lower: 'Alt',
        check: 'Çalışma adımları', open: 'Alıştırmayı aç', noSource: 'Dosya yok',
    } : {
        exercise: 'Training cases', ref: 'Record', arch: 'Arch', upper: 'Upper', lower: 'Lower',
        check: 'Exercise steps', open: 'Open exercise', noSource: 'No file',
    };
    return (
        <UiNode as="main" className="academic-workspace" translateChildren={false}>
            <UiNode as="header" className="academic-header" translateChildren={false}>
                <DentayaIcon name="guide" size={18}/>
                <UiNode as="h1">{copy.academicTitle}</UiNode>
                {workspace?.name && <UiNode as="span" className="academic-org"><UserText>{workspace.name}</UserText></UiNode>}
                <Link href="/community" className="academic-action" translateChildren={false}>{copy.community}</Link>
            </UiNode>
            <UiNode as="div" className="academic-document" translateChildren={false}>
                <UiNode as="section" className="academic-register" aria-label={labels.exercise} translateChildren={false}>
                    <UiNode as="h2">{labels.exercise}</UiNode>
                    <UiNode as="div" className="academic-table-scroll" translateChildren={false}>
                        <UiNode as="table" translateChildren={false}>
                            <UiNode as="thead"><UiNode as="tr">
                                <UiNode as="th" scope="col">{labels.ref}</UiNode>
                                <UiNode as="th" scope="col">{copy.education}</UiNode>
                                <UiNode as="th" scope="col">{labels.arch}</UiNode>
                                <UiNode as="th" scope="col" translateChildren={false}>{format.tooth}</UiNode>
                                <UiNode as="th" scope="col">{format.file}</UiNode>
                            </UiNode></UiNode>
                            <UiNode as="tbody" translateChildren={false}>{TRAINING_CASES.map(item => (
                                <UiNode as="tr" key={item.id} data-current={selected.id === item.id} translateChildren={false}>
                                    <UiNode as="td">{item.id}</UiNode>
                                    <UiNode as="td" translateChildren={false}>
                                        <UiNode as="button" type="button" className="academic-select" aria-pressed={selected.id === item.id}
                                            onClick={() => setSelected(item)} translateChildren={false}>{t(item.title)}</UiNode>
                                    </UiNode>
                                    <UiNode as="td">{labels[item.arch]}</UiNode>
                                    <UiNode as="td">{item.teeth.join(', ') || '—'}</UiNode>
                                    <UiNode as="td">{item.scan ?? '—'}</UiNode>
                                </UiNode>
                            ))}</UiNode>
                        </UiNode>
                    </UiNode>
                </UiNode>
                <UiNode as="aside" className="academic-reader" aria-labelledby="academic-exercise-title" translateChildren={false}>
                    <UiNode as="div" className="academic-reader-header" translateChildren={false}>
                        <UiNode as="span">{selected.id}</UiNode>
                        <UiNode as="h2" id="academic-exercise-title">{t(selected.title)}</UiNode>
                        <UiNode as="span" translateChildren={false}>{format.file} {selected.scan ?? labels.noSource}</UiNode>
                    </UiNode>
                    <UiNode as="p" translateChildren={false}>{t(selected.description)}</UiNode>
                    <UiNode as="h3">{labels.check}</UiNode>
                    <UiNode as="ol" translateChildren={false}>{selected.checks.map(check =>
                        <UiNode as="li" key={check} translateChildren={false}>{t(check)}</UiNode>)}</UiNode>
                    <Link href={'/training?case=' + encodeURIComponent(selected.id)} className="academic-action" translateChildren={false}>{labels.open}</Link>
                </UiNode>
            </UiNode>
        </UiNode>
    );
}

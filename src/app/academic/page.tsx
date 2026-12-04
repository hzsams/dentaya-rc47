'use client';

import UiNode from '@/lib/i18n/UiNode';

import Link from '@/lib/i18n/UiLink';
import { useTranslation } from '@/lib/i18n';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { useWorkspaceSession } from '@/app/WorkspaceSession';
import { TRAINING_CASES } from '@/lib/training-cases';
import DentayaIcon from '@/app/DentayaIcon';

const format = {fdi:'FDI', stl:'STL'};

export default function AcademicHome() {
    const {locale,t} = useTranslation();
    const copy = workspaceText(locale);
    const {workspace} = useWorkspaceSession();
    return <UiNode as="main" translateChildren={false} className="dy-role-home">
        <UiNode as="header" translateChildren={false}><DentayaIcon name="guide" size={21}/><UiNode as="h1" translateChildren={false}>{copy.academicTitle}</UiNode><UiNode as="span" translateChildren={false}>{workspace?.name}</UiNode></UiNode>
        <UiNode as="section" translateChildren={false} aria-label={copy.education}>
            <UiNode as="div" translateChildren={false} className="dy-role-section"><UiNode as="h2" translateChildren={false}>{copy.education}</UiNode><Link href="/community">{copy.community}</Link></UiNode>
            <UiNode as="table" translateChildren={false}><UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}><UiNode as="th" translateChildren={false} scope="col">{format.fdi}</UiNode><UiNode as="th" translateChildren={false} scope="col">{copy.education}</UiNode><UiNode as="th" translateChildren={false} scope="col">{format.stl}</UiNode></UiNode></UiNode>
                <UiNode as="tbody" translateChildren={false}>{TRAINING_CASES.map(item => <UiNode as="tr" translateChildren={false} key={item.id}>
                    <UiNode as="td" translateChildren={false}>{item.teeth.join(', ') || '—'}</UiNode>
                    <UiNode as="td" translateChildren={false}><Link href={'/training?case='+encodeURIComponent(item.id)} translateChildren={false}>{t(item.title)}</Link></UiNode>
                    <UiNode as="td" translateChildren={false}>{item.scan ?? '—'}</UiNode>
                </UiNode>)}</UiNode>
            </UiNode>
        </UiNode>
    </UiNode>;
}

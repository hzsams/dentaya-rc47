'use client';

import UiNode from '@/lib/i18n/UiNode';

import Link from '@/lib/i18n/UiLink';
import { useTranslation } from '@/lib/i18n';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { BrandLogo } from '@/app/BrandLogo';

export default function DemoEntry() {
    const {locale}=useTranslation(), copy=workspaceText(locale);
    return <UiNode as="main" translateChildren={false} className="dy-workspace-access"><UiNode as="section" translateChildren={false} className="dy-workspace-dialog">
        <UiNode as="header" translateChildren={false}><BrandLogo width={151} height={34}/><UiNode as="h1" translateChildren={false}>{copy.localStart}</UiNode></UiNode>
        <UiNode as="div" translateChildren={false} className="dy-workspace-options"><Link href="/training">{copy.demo}</Link><Link href="/local-aya">{copy.localAya}</Link></UiNode>
        <UiNode as="footer" translateChildren={false}><Link href="/login">Giriş Yap</Link></UiNode>
    </UiNode></UiNode>;
}

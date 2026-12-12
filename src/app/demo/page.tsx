'use client';

import UiNode from '@/lib/i18n/UiNode';
import Link from '@/lib/i18n/UiLink';
import { useTranslation } from '@/lib/i18n';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { BrandLogo } from '@/app/BrandLogo';
import './demo-launcher.css';

export default function DemoEntry() {
    const {locale}=useTranslation(), copy=workspaceText(locale);
    return <UiNode as="main" className="demo-launcher">
        <UiNode as="section" aria-labelledby="demo-launcher-title">
            <UiNode as="header">
                <BrandLogo width={112} height={28}/>
                <UiNode as="h1" id="demo-launcher-title" translateChildren={false}>{copy.localStart}</UiNode>
            </UiNode>
            <UiNode as="nav" aria-labelledby="demo-launcher-title">
                <Link href="/training" translateChildren={false}>
                    <UiNode as="strong" translateChildren={false}>{copy.demo}</UiNode>
                    <UiNode as="span" translateChildren={false}>{copy.trainingScanInfo}</UiNode>
                    <UiNode as="span" aria-hidden="true">›</UiNode>
                </Link>
                <Link href="/local-aya" translateChildren={false}>
                    <UiNode as="strong" translateChildren={false}>{copy.localAya}</UiNode>
                    <UiNode as="span" aria-hidden="true">›</UiNode>
                </Link>
            </UiNode>
            <UiNode as="footer"><Link href="/login">Giriş Yap</Link></UiNode>
        </UiNode>
    </UiNode>;
}

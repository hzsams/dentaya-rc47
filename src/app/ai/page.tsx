'use client';
import UiNode from "@/lib/i18n/UiNode";
import Link from '@/lib/i18n/UiLink';
import {useTranslation} from '@/lib/i18n';
import {MINI_GAME_TEXT} from '@/lib/i18n/mini-games';
import {dentalFactLanguage} from '@/lib/dental-language';
import {ayaModuleFromParam} from '@/lib/aya-module-navigation';
import {useSearchParams} from 'next/navigation';
import {Suspense} from 'react';
import AyaChat from './AyaChat';

function ModuleAwareChat() {
    const {locale} = useTranslation();
    const language = dentalFactLanguage(locale);
    const moduleIds = useSearchParams().getAll('module');
    const sourceModule = ayaModuleFromParam(moduleIds.length === 1 ? moduleIds[0] : null);
    return <AyaChat key={sourceModule?.id ?? 'general'} sourceModule={sourceModule}
        workspaceTool={<Link className="aya-game-command" href="/mini-game" lang={language} translateChildren={false}>{MINI_GAME_TEXT[language].hub}</Link>}/>;
}

export default function AyaPage() {
    return <UiNode as="main" className="aya-page aya-desktop-page"><Suspense><ModuleAwareChat /></Suspense></UiNode>;
}

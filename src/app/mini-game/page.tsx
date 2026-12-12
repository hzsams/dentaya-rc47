'use client';

import UiNode from '@/lib/i18n/UiNode';
import Link from '@/lib/i18n/UiLink';
import {useTranslation} from '@/lib/i18n';
import {dentalFactLanguage} from '@/lib/dental-language';
import {LOADING_PLAY_TEXT} from '@/lib/i18n/loading-play';
import MiniGameHub from '../loading-play/MiniGameHub';
import {MINI_GAME_TEXT} from '@/lib/i18n/mini-games';
import DentalFacts from '../loading-play/DentalFacts';
import './mini-game-workbench.css';

export default function MiniGame() {
    const {locale} = useTranslation();
    const language = dentalFactLanguage(locale);
    const copy = LOADING_PLAY_TEXT[language];
    const games = MINI_GAME_TEXT[language];
    return <UiNode as="main" translateChildren={false} className="kusp-page mini-game-workbench" lang={language} dir="ltr">
        <UiNode as="header" translateChildren={false}>
            <UiNode as="h1" translateChildren={false}>{games.hub}</UiNode>
            <Link href="/workspace">← {copy.back}</Link>
        </UiNode>
        <UiNode as="div" translateChildren={false} className="kusp-page-grid">
            <MiniGameHub/>
            <UiNode as="aside" translateChildren={false}>
                <DentalFacts showGame={false}/>
                <UiNode as="p" translateChildren={false} className="kusp-language-note">{copy.footer}</UiNode>
            </UiNode>
        </UiNode>
    </UiNode>;
}

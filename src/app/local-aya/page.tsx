'use client';

import UiNode from '@/lib/i18n/UiNode';

import AyaChat from '@/app/ai/AyaChat';

export default function LocalAyaPage() {
    return <UiNode as="main" translateChildren={false} className="aya-page aya-desktop-page aya-local-page"><AyaChat/></UiNode>;
}

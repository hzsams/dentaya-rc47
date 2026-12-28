'use client';

import { useEffect, useState } from 'react';
import { useTranslation } from '@/lib/i18n';
import Link from '@/lib/i18n/UiLink';
import UserText from '@/lib/i18n/UserText';
import UiNode from '@/lib/i18n/UiNode';
import { supabase } from '@/lib/supabase';
import { isOrganizationId, type Workspace } from '@/lib/workspace-membership';
import { useDentayaThemeRuntime } from '@/app/dentaya-theme';

type Reply = {
    id: string;
    created_at: string;
    created_by: string;
    body: string;
    author: {display_name: string} | null;
    post: {id: string; title: string; profile_id: string; status: string};
};

const pageSize = 50;

// Academic accounts have a personal community profile. Clinic/lab conversations
// and their read receipts have no academic participant column.
async function loadReplies(userId: string, offset: number, signal: AbortSignal) {
    const profile = await supabase.from('community_profiles').select('id,user_id,kind')
        .eq('user_id', userId).eq('kind', 'person').abortSignal(signal).maybeSingle();
    if (profile.error) throw profile.error;
    const account = profile.data;
    if (!account || account.user_id !== userId || account.kind !== 'person' || !isOrganizationId(account.id))
        return { rows: [], more: false };
    const result = await supabase.from('community_comments')
        .select('id,created_at,created_by,body,author:community_profiles!profile_id(display_name),post:community_posts!post_id!inner(id,title,profile_id,status)')
        .eq('post.profile_id', account.id).eq('post.status', 'published').neq('created_by', userId)
        .order('created_at', {ascending:false}).order('id', {ascending:false})
        .range(offset, offset + pageSize).abortSignal(signal);
    if (result.error) throw result.error;
    const list = (result.data ?? []) as unknown as Reply[];
    return { rows: list.slice(0, pageSize).filter(row => row.post?.profile_id === account.id
        && isOrganizationId(row.post.id) && row.post.status === 'published' && row.created_by !== userId),
        more: list.length > pageSize };
}

export default function AcademicReplies({workspace}: {workspace: Workspace}) {
    const { t, intlLocale } = useTranslation();
    useDentayaThemeRuntime();
    const [replies, setReplies] = useState<Reply[]>([]);
    const [request, setRequest] = useState({offset:0});
    const [status, setStatus] = useState<'loading'|'ready'|'failed'>('loading');
    const [more, setMore] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        void loadReplies(workspace.userId, request.offset, controller.signal).then(result => {
            if (controller.signal.aborted) return;
            setReplies(previous => {
                if (!request.offset) return result.rows;
                const known = new Set(previous.map(row => row.id));
                return [...previous, ...result.rows.filter(row => !known.has(row.id))];
            });
            setMore(result.more);
            setStatus('ready');
        }).catch(() => { if (!controller.signal.aborted) setStatus('failed'); });
        return () => controller.abort();
    }, [workspace.userId, request]);

    function fetchPage(offset: number) {
        setStatus('loading');
        setRequest({offset});
    }
    const time = new Intl.DateTimeFormat(intlLocale(), {dateStyle:'medium',timeStyle:'short'});
    return <UiNode as="main" className="messages-page academic-replies">
        <UiNode as="header" className="message-page-header">
            <UiNode as="h1">Yorumlar</UiNode>
            <UiNode as="div" className="message-page-actions">
                <UiNode as="button" type="button" onClick={() => fetchPage(0)} disabled={status==='loading'}>Yenile</UiNode>
                <Link href="/community">Forum</Link>
            </UiNode>
        </UiNode>
        <UiNode as="section" aria-busy={status==='loading'} aria-labelledby="reply-profile">
            <UiNode as="h2" id="reply-profile">Kişisel profil</UiNode>
            {status==='failed' && <UiNode as="p" role="alert">İşlem tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin.</UiNode>}
            {status==='loading' && <UiNode as="p" role="status">Yükleniyor…</UiNode>}
            {status==='ready' && !replies.length && <UiNode as="p" role="status">Sonuç bulunamadı.</UiNode>}
            <UiNode as="ul">
                {replies.map(row => <UiNode as="li" key={row.id}>
                    <UiNode as="strong"><UserText>{row.author?.display_name || t("Profil")}</UserText></UiNode>
                    <UiNode as="time" dateTime={row.created_at}><UserText>{time.format(new Date(row.created_at))}</UserText></UiNode>
                    <Link href={'/community/post/' + row.post.id}><UserText>{row.post.title || t("Paylaşım")}</UserText></Link>
                    <UiNode as="p"><UserText>{row.body}</UserText></UiNode>
                </UiNode>)}
            </UiNode>
            {more && <UiNode as="button" type="button" disabled={status==='loading'}
                onClick={() => fetchPage(status==='failed' ? request.offset : request.offset + pageSize)}>Diğer yorumlar</UiNode>}
        </UiNode>
    </UiNode>;
}

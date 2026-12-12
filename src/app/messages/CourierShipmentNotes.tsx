"use client";

import { useEffect, useState } from 'react';
import { logisticsMode } from '@/app/logistics/workspace';
import { useTranslation } from '@/lib/i18n';
import Link from '@/lib/i18n/UiLink';
import UiNode from '@/lib/i18n/UiNode';
import UserText from '@/lib/i18n/UserText';
import { supabase } from '@/lib/supabase';
import type { Workspace } from '@/lib/workspace-membership';

const tr = {
    heading: 'Gönderi notları', summary: 'Son 100 tamamlanmış gönderinin teslimat notları burada okunabilir.',
    tracking: 'Takip numarası', note: 'Teslimat notu', date: 'Kayıt zamanı', history: 'Gönderi geçmişi',
    loading: 'Notlar yükleniyor…', empty: 'Bu gönderilerde kayıtlı teslimat notu yok.', reload: 'Yenile',
    failed: 'Teslimat notları yüklenemedi.', denied: 'Bu hesap gönderi notlarına erişemiyor.',
};
const en: typeof tr = {
    heading: 'Shipment notes', summary: 'Read the delivery notes from the 100 most recently completed shipments.',
    tracking: 'Tracking number', note: 'Delivery note', date: 'Recorded at', history: 'Shipment history',
    loading: 'Loading notes…', empty: 'These shipments have no recorded delivery notes.', reload: 'Refresh',
    failed: 'Delivery notes could not be loaded.', denied: 'This account cannot access shipment notes.',
};

type Note = { shipment_id: string; delivery_note: string; created_at: string; tracking: string };
type ReadState = { status: 'loading' | 'failed' | 'ready'; notes: Note[] };

export default function CourierShipmentNotes({ workspace }: { workspace: Workspace }) {
    const { locale, intlLocale } = useTranslation();
    const copy = locale === 'tr' ? tr : en;
    const { id: organizationId, userId, type, role } = workspace;
    const mode = logisticsMode(type, role);
    const [revision, setRevision] = useState(0);
    const [read, setRead] = useState<ReadState>({status:'loading', notes:[]});
    useEffect(() => {
        if (mode !== 'dispatcher' && mode !== 'driver') return;
        const request = new AbortController();
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
        async function load() {
            let shipments = supabase.from('shipments').select('id,tracking_code').eq('courier_org_id', organizationId).eq('status', 'delivered');
            if (mode === 'driver') {
                const drivers = await supabase.from('courier_drivers').select('id').eq('organization_id', organizationId).eq('user_id', userId).abortSignal(signal);
                if (drivers.error) throw drivers.error;
                const driverIds = (drivers.data ?? []).map(driver => driver.id);
                if (!driverIds.length) return [];
                shipments = shipments.in('courier_driver_id', driverIds);
            }
            const result = await shipments.order('delivered_at', {ascending:false}).limit(100).abortSignal(signal);
            if (result.error) throw result.error;
            const references = new Map((result.data ?? []).map(row => [row.id, row.tracking_code || row.id]));
            if (!references.size) return [];
            const proofs = await supabase.from('shipment_delivery_proofs').select('shipment_id,delivery_note,created_at')
                .in('shipment_id', [...references.keys()]).not('delivery_note', 'is', null).order('created_at', {ascending:false}).abortSignal(signal);
            if (proofs.error) throw proofs.error;
            return (proofs.data ?? []).flatMap(row => {
                const tracking = references.get(row.shipment_id);
                return tracking && typeof row.delivery_note === 'string' && row.delivery_note.trim() ? [{...row, tracking}] : [];
            });
        }
        void load().then(notes => { if (!request.signal.aborted) setRead({status:'ready', notes}); })
            .catch(() => { if (!request.signal.aborted) setRead({status:'failed', notes:[]}); });
        return () => request.abort();
    }, [organizationId, userId, mode, revision]);

    const allowed = mode === 'dispatcher' || mode === 'driver';
    const formatDate = new Intl.DateTimeFormat(intlLocale(), {dateStyle:'short', timeStyle:'short'});
    function reload() {
        setRead({status:'loading', notes:[]});
        setRevision(value => value + 1);
    }
    return <UiNode as="main" className="courier-shipment-notes" translateChildren={false}>
        <UiNode as="header" className="message-page-header" translateChildren={false}>
            <UiNode as="h1">{copy.heading}</UiNode>
            {allowed && <UiNode as="div" className="message-page-actions" translateChildren={false}>
                <Link href="/logistics?view=history" translateChildren={false}>{copy.history}</Link>
                <UiNode as="button" type="button" onClick={reload} disabled={read.status === 'loading'}>{copy.reload}</UiNode>
            </UiNode>}
        </UiNode>
        {!allowed ? <UiNode as="p" role="alert">{copy.denied}</UiNode>
            : read.status === 'failed' ? <UiNode as="p" role="alert">{copy.failed}</UiNode>
                : read.status === 'loading' || !read.notes.length ? <UiNode as="p" role="status">{read.status === 'loading' ? copy.loading : copy.empty}</UiNode>
                    : <UiNode as="div" className="shipment-note-table" translateChildren={false}>
                        <UiNode as="table" translateChildren={false}>
                            <UiNode as="caption">{copy.summary}</UiNode>
                            <UiNode as="thead" translateChildren={false}><UiNode as="tr" translateChildren={false}>
                                {[copy.tracking, copy.note, copy.date].map(label => <UiNode as="th" key={label} scope="col">{label}</UiNode>)}
                            </UiNode></UiNode>
                            <UiNode as="tbody" translateChildren={false}>{read.notes.map(note => <UiNode as="tr" key={note.shipment_id} data-shipment-note={note.shipment_id} translateChildren={false}>
                                <UiNode as="th" scope="row"><UserText>{note.tracking}</UserText></UiNode>
                                <UiNode as="td"><UserText>{note.delivery_note}</UserText></UiNode>
                                <UiNode as="td"><UiNode as="time" dateTime={note.created_at}>{formatDate.format(new Date(note.created_at))}</UiNode></UiNode>
                            </UiNode>)}</UiNode>
                        </UiNode>
                    </UiNode>}
    </UiNode>;
}

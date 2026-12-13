import { Suspense } from 'react';
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import CadEntry from './CadEntry';

export default function DesignPage() {
    return <Suspense fallback={<LoadingExperience title="CAD çalışma alanı hazırlanıyor…"/>}>
        <CadEntry/>
    </Suspense>;
}

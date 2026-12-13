'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { requestedCadCase } from '../../../electron/cad-route.cjs';
import LoadingExperience from '@/app/loading-play/LoadingExperience';
import CadJobCenter from './CadJobCenter';

const Workbench = dynamic(() => import('./DesignStudioClient'), {
    ssr: false,
    loading: () => <LoadingExperience title="CAD çalışma alanı hazırlanıyor…"/>,
});

export default function CadEntry() {
    const caseId = requestedCadCase(useSearchParams());
    return caseId ? <Workbench/> : <CadJobCenter/>;
}

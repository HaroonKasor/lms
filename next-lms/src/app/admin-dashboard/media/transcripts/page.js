import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import TranscriptsAdmin from '@/components/admin/media/transcripts/TranscriptsAdmin';
import { m } from '@/components/admin/media/strings';

// Phase 4d: transcripts (Figma row 395:37502): the queue and ?edit=<transcriptId>.

export const metadata = { title: m.trMeta, robots: { index: false, follow: false } };

export default async function MediaTranscriptsPage() {
    const user = await requireStaff('/admin-dashboard/media/transcripts');
    return (
        <Suspense fallback={null}>
            <TranscriptsAdmin user={user} />
        </Suspense>
    );
}

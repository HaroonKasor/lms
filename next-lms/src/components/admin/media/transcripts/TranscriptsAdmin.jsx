'use client';

import { useSearchParams } from 'next/navigation';
import TranscriptEditor from './TranscriptEditor';
import TranscriptQueue from './TranscriptQueue';

const ID = /^\d{1,12}$/;

/** /admin-dashboard/media/transcripts — the queue and ?edit=<transcriptId> (full page). */
export default function TranscriptsAdmin({ user }) {
    const params = useSearchParams();
    const editId = params.get('edit');
    if (editId && ID.test(editId)) return <TranscriptEditor key={editId} user={user} transcriptId={editId} />;
    return <TranscriptQueue user={user} />;
}

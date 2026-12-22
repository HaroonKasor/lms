'use client';

import { useSearchParams } from 'next/navigation';
import MediaForm from './MediaForm';
import MediaListView from './MediaListView';

const ID = /^\d{1,12}$/;

/** /admin-dashboard/media — the list, ?new=1 and ?edit=<id> (full pages, ui-design-rules §1). */
export default function MediaLibrary({ user }) {
    const params = useSearchParams();
    const editId = params.get('edit');
    if (params.get('new') === '1') return <MediaForm key="new" user={user} itemId={null} />;
    if (editId && ID.test(editId)) return <MediaForm key={`e-${editId}`} user={user} itemId={editId} />;
    return <MediaListView user={user} />;
}

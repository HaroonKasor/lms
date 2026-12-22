import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import MediaLibrary from '@/components/admin/media/library/MediaLibrary';
import { m } from '@/components/admin/media/strings';

// Phase 4d: media library (Figma row 395:37463): list, ?new=1, ?edit=<id>.
// Admins see every item; the API limits instructors to their own.

export const metadata = { title: m.mediaMeta, robots: { index: false, follow: false } };

export default async function MediaLibraryPage() {
    const user = await requireStaff('/admin-dashboard/media');
    return (
        <Suspense fallback={null}>
            <MediaLibrary user={user} />
        </Suspense>
    );
}

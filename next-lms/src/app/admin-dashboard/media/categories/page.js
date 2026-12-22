import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import MediaCategoriesAdmin from '@/components/admin/media/categories/MediaCategoriesAdmin';
import { m } from '@/components/admin/media/strings';

// Phase 4d: media categories (Figma row 395:37435). Admin only: the API
// (/api/admin/media/categories) requires an admin session, so instructors
// are sent back to their dashboard instead of seeing a page that cannot load.

export const metadata = { title: m.catMeta, robots: { index: false, follow: false } };

export default async function MediaCategoriesPage() {
    const user = await requireStaff('/admin-dashboard/media/categories', ['admin']);
    return (
        <Suspense fallback={null}>
            <MediaCategoriesAdmin user={user} />
        </Suspense>
    );
}

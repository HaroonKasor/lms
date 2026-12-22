import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import MediaCoursesAdmin from '@/components/admin/media/courses/MediaCoursesAdmin';
import { m } from '@/components/admin/media/strings';

// Phase 4d: media courses (Figma row 395:37530): list, ?new=1, ?edit=<id>.

export const metadata = { title: m.mcMeta, robots: { index: false, follow: false } };

export default async function MediaCoursesPage() {
    const user = await requireStaff('/admin-dashboard/media/courses');
    return (
        <Suspense fallback={null}>
            <MediaCoursesAdmin user={user} />
        </Suspense>
    );
}

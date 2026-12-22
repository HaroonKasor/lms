import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import PackagesAdmin from '@/components/admin/lesson-packages/PackagesAdmin';
import { lp } from '@/components/admin/lesson-packages/strings';

// Phase 6 stage 3c: "สร้างบทเรียน" — native lesson packages: list, block
// editor, preview, publish with the server checklist (Figma P1–P3). Replaces
// the old mock course builder. Staff page (adminNav): admins see every
// package, instructors their own; /api/admin/lesson-packages scopes the list
// and authorises every row. No layout here: this page is the guard.
export const metadata = { title: lp.metaTitle, robots: { index: false, follow: false } };

export default async function AdminLessonPackagesPage() {
    const user = await requireStaff('/admin-dashboard/builder');
    return (
        <Suspense fallback={null}>
            <PackagesAdmin user={user} />
        </Suspense>
    );
}

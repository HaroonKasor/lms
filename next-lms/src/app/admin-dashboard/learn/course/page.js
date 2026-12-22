import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import CoursesAdmin from '@/components/admin/courses/CoursesAdmin';
import { c } from '@/components/admin/courses/strings';

// Phase 4b: course list + create / edit wizard (Figma 501:60805, v2 530:61102).
// Admins and instructors (the proxy and the admin-dashboard layout gate the
// route; instructors see only their own courses because the API filters).
// The list or the wizard is chosen by search params on the client.

export const metadata = { title: c.metaTitle, robots: { index: false, follow: false } };

export default async function AdminCoursesPage() {
    const user = await requireStaff('/admin-dashboard/learn/course');
    return (
        <Suspense fallback={null}>
            <CoursesAdmin user={user} />
        </Suspense>
    );
}

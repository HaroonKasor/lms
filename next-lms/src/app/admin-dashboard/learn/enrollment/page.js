import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import EnrolmentAdmin from '@/components/admin/enrolment/EnrolmentAdmin';
import { e } from '@/components/admin/enrolment/strings';

// Phase 4c: ลงทะเบียน (Figma 395:37620). Admin only: the enrolment APIs it uses
// (GET /api/enrollments?scope=all, PATCH /api/admin/enrollments/status) are admin-only.

export const metadata = { title: e.enrolMeta, robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const query = await searchParams;
    const course = /^\d{1,12}$/.test(String(query?.course || '')) ? String(query.course) : '';
    const user = await requireStaff('/admin-dashboard/learn/enrollment', ['admin']);
    return (
        <Suspense fallback={null}>
            <EnrolmentAdmin user={user} initialCourse={course} />
        </Suspense>
    );
}

import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import BatchEnrolment from '@/components/admin/enrolment/BatchEnrolment';
import { e } from '@/components/admin/enrolment/strings';

// Phase 4c: ลงทะเบียนแบบกลุ่ม (Figma 395:37648). Admin only (enrolling other
// users through POST /api/enrollments needs an admin session).

export const metadata = { title: e.batchMeta, robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const query = await searchParams;
    const course = /^\d{1,12}$/.test(String(query?.course || '')) ? String(query.course) : '';
    const user = await requireStaff('/admin-dashboard/learn/batch-enrollment', ['admin']);
    return (
        <Suspense fallback={null}>
            <BatchEnrolment user={user} initialCourse={course} />
        </Suspense>
    );
}

import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import LearnerStatus from '@/components/admin/enrolment/LearnerStatus';
import { e } from '@/components/admin/enrolment/strings';

// Phase 4c: สถานะผู้เรียน (Figma 395:37671). Admins and instructors (the proxy
// allows instructors here); the round learners API limits instructors to
// their own courses, and suspend / restore stay admin-only in the API.

export const metadata = { title: e.statusMeta, robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const query = await searchParams;
    const course = /^\d{1,12}$/.test(String(query?.course || '')) ? String(query.course) : '';
    const user = await requireStaff('/admin-dashboard/learn/learner-status');
    return (
        <Suspense fallback={null}>
            <LearnerStatus user={user} initialCourse={course} />
        </Suspense>
    );
}

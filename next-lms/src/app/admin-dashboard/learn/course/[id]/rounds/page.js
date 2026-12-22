import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/components/admin/common/requireStaff';
import RoundsAdmin from '@/components/admin/rounds/RoundsAdmin';
import { r } from '@/components/admin/rounds/strings';

// Phase 4c: rounds of a course, round add/edit and round learners
// (Figma 501:60858). Admins and the instructor who created the course; the
// proxy allows instructors under /admin-dashboard/learn/course and the API
// enforces "own courses only".

export const metadata = { title: r.metaTitle, robots: { index: false, follow: false } };

export default async function CourseRoundsPage({ params }) {
    const { id } = await params;
    if (!/^\d{1,12}$/.test(String(id))) notFound();
    const user = await requireStaff(`/admin-dashboard/learn/course/${id}/rounds`);
    return (
        <Suspense fallback={null}>
            <RoundsAdmin user={user} courseId={String(id)} />
        </Suspense>
    );
}

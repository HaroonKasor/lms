import { notFound } from 'next/navigation';
import DetailError from '@/components/course-detail/DetailError';
import DetailShell from '@/components/course-detail/DetailShell';
import ReviewsPageView from '@/components/course-detail/ReviewsPageView';
import { getViewer, loadCourse, loadReviewsPage, parseCourseId } from '@/components/course-detail/data';
import { normaliseEnrollmentStatus } from '@/components/course-detail/state';
import { s } from '@/components/course-detail/strings';

// B1.5 รีวิวทั้งหมด (Figma 410:11826) with B5.2–B5.4. Public page; writing,
// editing and deleting are checked by the reviews API.

export async function generateMetadata({ params }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const result = await loadCourse(id);
    if (result.status === 'notFound') notFound();
    if (result.status !== 'ok') return { title: `${s.reviewsPageTitle} · ${s.pageTitleSuffix}`, robots: { index: false } };
    return {
        title: `${s.reviewsPageTitle} · ${result.course.title} · ${s.pageTitleSuffix}`,
        robots: { index: false, follow: true },
    };
}

export default async function CourseReviewsPage({ params }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const result = await loadCourse(id);
    if (result.status === 'notFound') notFound();
    if (result.status !== 'ok') {
        return (
            <DetailShell user={await getViewer()}>
                <DetailError />
            </DetailShell>
        );
    }
    const data = await loadReviewsPage(result.course);
    return (
        <DetailShell user={data.viewer}>
            <ReviewsPageView
                course={{ id: Number(result.course.id), title: result.course.title, coverUrl: data.course.coverUrl }}
                initial={data.reviews}
                initialError={data.reviewsError}
                viewer={data.viewer}
                enrollmentStatus={normaliseEnrollmentStatus(data.enrollment?.status)}
            />
        </DetailShell>
    );
}

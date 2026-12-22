import { notFound, redirect } from 'next/navigation';
import LearnerPageShell from '@/components/learner-home/LearnerPageShell';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';
import { parseCourseId } from '@/components/course-detail/data';
import { loadCourseAccess, parseQuizParam } from '@/components/quiz/courseAccess';
import PageLoadError from '@/components/quiz/PageLoadError';
import QuizApp from '@/components/quiz/QuizApp';
import { q } from '@/components/quiz/strings';

// Course quiz L1.1–L1.7 (Figma 278:4, 278:111, 279:137, 279:239, 379:2199,
// 379:2450, 379:2703). Replaces the legacy quiz page in place.
// Server: session (requireLearner re-checks it against the DB), course
// (unknown → 404 before anything renders; no Suspense here), enrolment
// (none → the course page with a toast param). The quiz itself loads and
// submits in the browser through /api/quizzes.

export const metadata = { title: q.metaTitle, robots: { index: false, follow: false } };

export default async function CourseQuizPage({ params, searchParams }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const query = (await searchParams) || {};
    const quizId = parseQuizParam(query.quiz);
    // ?attempt= (a past attempt's report) only means something with ?quiz=.
    const attemptId = quizId ? parseQuizParam(query.attempt) : null;
    const nextPath = `/courses/${id}/quiz${quizId ? `?quiz=${quizId}${attemptId ? `&attempt=${attemptId}` : ''}` : ''}`;

    const { viewer } = await requireLearner(nextPath);
    const access = await loadCourseAccess(id);
    if (access.status === 'notFound') notFound();
    if (access.status === 'unauthenticated') redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    if (access.status === 'notEnrolled') redirect(`/courses/${id}?toast=not-enrolled`);
    const unreadCount = await loadUnreadCount();

    return (
        <LearnerPageShell user={viewer} unreadCount={unreadCount} activeHref="/my-courses">
            {access.status === 'ok' ? (
                <QuizApp key={quizId || 'course'} course={access.course} quizId={quizId} attemptId={attemptId} />
            ) : (
                <PageLoadError title={q.courseError} retryLabel={q.retry} />
            )}
        </LearnerPageShell>
    );
}

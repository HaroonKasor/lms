import { notFound, redirect } from 'next/navigation';
import LearnerPageShell from '@/components/learner-home/LearnerPageShell';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';
import { parseCourseId } from '@/components/course-detail/data';
import { loadCourseAccess } from '@/components/quiz/courseAccess';
import PageLoadError from '@/components/quiz/PageLoadError';
import { loadQuestionnaire } from '@/components/questionnaire/data';
import QuestionnaireView from '@/components/questionnaire/QuestionnaireView';
import { qs } from '@/components/questionnaire/strings';

// Post-course questionnaire L2.1–L2.4 (Figma 281:338, 382:39947, 382:40088,
// 281:464). Server: session, course (unknown → 404 before anything renders;
// no Suspense here), enrolment (none → the course page with a toast param),
// questionnaire status (NOT_REQUIRED → back to the course).

export const metadata = { title: qs.metaTitle, robots: { index: false, follow: false } };

export default async function CourseQuestionnairePage({ params }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const nextPath = `/courses/${id}/questionnaire`;

    const { viewer } = await requireLearner(nextPath);
    const access = await loadCourseAccess(id);
    if (access.status === 'notFound') notFound();
    if (access.status === 'unauthenticated') redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    if (access.status === 'notEnrolled') redirect(`/courses/${id}?toast=not-enrolled`);

    const loaded = access.status === 'ok' ? await loadQuestionnaire(id) : { status: 'error' };
    if (loaded.status === 'notFound') notFound();
    if (loaded.status === 'unauthenticated') redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    if (loaded.status === 'ok' && loaded.data.status === 'NOT_REQUIRED') redirect(`/courses/${id}`);
    const unreadCount = await loadUnreadCount();

    return (
        <LearnerPageShell user={viewer} unreadCount={unreadCount} activeHref="/my-courses">
            {loaded.status === 'ok' ? (
                <QuestionnaireView course={access.course} status={loaded.data.status} questionnaire={loaded.data.questionnaire} />
            ) : (
                <PageLoadError title={qs.loadError} retryLabel={qs.retry} />
            )}
        </LearnerPageShell>
    );
}

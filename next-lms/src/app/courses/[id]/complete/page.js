import { notFound, redirect } from 'next/navigation';
import LearnerShell from '@/components/shells/LearnerShell';
import AssistantButton from '@/components/course-detail/AssistantButton';
import { parseCourseId } from '@/components/course-detail/data';
import { requireLearner } from '@/components/catalog/shellUser';
import { loadCompletionPage } from '@/components/player/completionData';
import CompletionView from '@/components/player/CompletionView';
import CompletionError from '@/components/player/CompletionError';

// B5.1 course completed. A full learner page (Figma 160:426 uses the learner
// header, not the player chrome), so a revisit or a shared link works too.
export const metadata = { robots: { index: false, follow: false } };

export default async function CourseCompletePage({ params }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const user = await requireLearner(`/courses/${id}/complete`);
    const result = await loadCompletionPage(id);

    if (result.status === 'notFound') notFound();
    if (result.status === 'unauthenticated') redirect(`/login?next=${encodeURIComponent(`/courses/${id}/complete`)}`);
    if (result.status === 'notEnrolled') redirect(`/courses/${id}?toast=not-enrolled`);
    if (result.status === 'notCompleted') redirect(result.isMedia ? `/courses/${id}/play` : `/courses/${id}/learn`);

    return (
        <LearnerShell
            user={user}
            activeHref="/my-courses"
            chatSlot={result.status === 'ok' && result.course.isMedia ? <AssistantButton href={`/courses/${id}/play?tab=ai`} /> : null}
        >
            {result.status === 'ok' ? <CompletionView data={result} /> : <CompletionError />}
        </LearnerShell>
    );
}

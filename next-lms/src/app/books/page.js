import BookShelf from '@/components/books/BookShelf';
import { parseShelfQuery } from '@/components/books/model';
import { b } from '@/components/books/strings';
import LearnerPageShell from '@/components/learner-home/LearnerPageShell';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';

// L7 ชั้นหนังสือ (Figma 351:34497). Signed-in only; the API lists only the books
// this learner may read (public, or course-only with an accepted enrolment).
export const metadata = { title: b.metaShelf, robots: { index: false } };

export default async function BooksPage({ searchParams }) {
    const initial = parseShelfQuery((await searchParams) || {});
    const params = new URLSearchParams();
    if (initial.q) params.set('q', initial.q);
    if (initial.filter !== 'all') params.set('filter', initial.filter);
    if (initial.sort !== 'recent') params.set('sort', initial.sort);
    const { viewer } = await requireLearner(`/books${params.toString() ? `?${params}` : ''}`);
    const unreadCount = await loadUnreadCount();
    return (
        <LearnerPageShell user={viewer} unreadCount={unreadCount} activeHref="/books">
            <BookShelf initial={initial} />
        </LearnerPageShell>
    );
}

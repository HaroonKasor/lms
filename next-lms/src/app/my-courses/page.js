import { Suspense } from 'react';
import LearnerPageShell from '@/components/learner-home/LearnerPageShell';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';
import MyCoursesSkeleton from '@/components/my-courses/MyCoursesSkeleton';
import MyCoursesView from '@/components/my-courses/MyCoursesView';
import { loadCourseRows } from '@/components/my-courses/data';
import { DEFAULT_SORT, DEFAULT_TAB, parseSort, parseTab } from '@/components/my-courses/rows';
import { m } from '@/components/my-courses/strings';

// B2.2 my courses (Figma 475:14889, a–h) with the B2.4 cancel confirm.
// Signed-in only: requireLearner re-checks the session and sends anyone else
// to /login?next=…. The tab and sort live in the URL; unknown values fall
// back to the defaults. The first render is the server's; the view handles
// tab / sort / page changes and the cancel flow in the browser.

export const metadata = { title: m.metaTitle, robots: { index: false } };

function returnPath(tab, sort) {
    const params = new URLSearchParams();
    if (tab !== DEFAULT_TAB) params.set('tab', tab);
    if (sort !== DEFAULT_SORT) params.set('sort', sort);
    const query = params.toString();
    return query ? `/my-courses?${query}` : '/my-courses';
}

export default async function MyCoursesPage({ searchParams }) {
    const query = await searchParams;
    const tab = parseTab(query?.tab);
    const sort = parseSort(query?.sort);
    const { viewer } = await requireLearner(returnPath(tab, sort));
    const unreadCount = await loadUnreadCount();
    return (
        <LearnerPageShell user={viewer} unreadCount={unreadCount} activeHref="/my-courses">
            <Suspense fallback={<MyCoursesSkeleton />}>
                <MyCoursesContent tab={tab} sort={sort} />
            </Suspense>
        </LearnerPageShell>
    );
}

async function MyCoursesContent({ tab, sort }) {
    const result = await loadCourseRows();
    const ok = result.status === 'ok';
    return (
        <MyCoursesView
            key={`${tab}:${sort}`}
            rows={ok ? result.rows : []}
            initialTab={tab}
            initialSort={sort}
            now={new Date().toISOString()}
            loadError={!ok}
        />
    );
}

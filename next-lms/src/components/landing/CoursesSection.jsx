import { Suspense } from 'react';
import { connection } from 'next/server';
import { EmptyState, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import CourseTabs from './CourseTabs';
import SectionError from './SectionError';
import { buildCourseTabs, getCourseCards } from './landingData';
import { CONTAINER, SectionHead } from './parts';
import { landingStrings } from './strings';

const c = landingStrings.courses;

/** 3 · คอร์สเรียนฟรี (404:11306): real public catalogue, most popular first. */
export default function CoursesSection() {
    return (
        <section aria-labelledby="landing-courses" className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 lg:pb-24')}>
            <SectionHead id="landing-courses" title={c.title} link={{ href: '/courses', label: c.seeAll }} />
            <Suspense fallback={<CoursesSkeleton />}>
                <CoursesContent />
            </Suspense>
        </section>
    );
}

export async function CoursesContent() {
    await connection();
    let tabs;
    try {
        tabs = buildCourseTabs(await getCourseCards());
    } catch (error) {
        console.error('[landing] courses failed', { name: error?.name, code: error?.code });
        return <SectionError title={c.error} />;
    }
    if (!tabs[0].courses.length) return <EmptyState title={c.empty} />;
    return <CourseTabs tabs={tabs} />;
}

/** Same footprint as the loaded tabs + two rows of 300px cards, so nothing jumps. */
export function CoursesSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-6">
            <span className="sr-only">{c.loading}</span>
            <div className="flex h-12 items-center gap-8 shadow-[inset_0_-1px_0_var(--color-line)]">
                {[56, 80, 96, 72].map((w) => (
                    <Skeleton key={w} width={w} />
                ))}
            </div>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className={cx('flex h-[300px] flex-col overflow-hidden rounded-control-sm border border-line', i > 3 && 'max-sm:hidden')}>
                        <Skeleton height={159} rounded="rounded-none" className="w-full" />
                        <div className="flex flex-col gap-2.5 p-4">
                            <Skeleton width="40%" height={12} />
                            <Skeleton width="90%" />
                            <Skeleton width="60%" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

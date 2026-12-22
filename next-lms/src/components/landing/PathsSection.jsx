import { Suspense } from 'react';
import { connection } from 'next/server';
import { EmptyState, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import PathTabs from './PathTabs';
import SectionError from './SectionError';
import { buildPathViews, getCourseCards, getPaths } from './landingData';
import { CONTAINER, SectionHead } from './parts';
import { landingStrings } from './strings';

const t = landingStrings.paths;

/** 4 · เส้นทางการเรียนรู้ (405:11421): published paths from GET /api/paths. */
export default function PathsSection() {
    return (
        <section aria-labelledby="landing-paths" className="bg-subtle">
            <div className={cx(CONTAINER, 'flex flex-col gap-8 py-16 lg:py-24')}>
                <SectionHead id="landing-paths" title={t.title} link={{ href: '/paths', label: t.seeAll }} />
                <Suspense fallback={<PathsSkeleton />}>
                    <PathsContent />
                </Suspense>
            </div>
        </section>
    );
}

export async function PathsContent() {
    await connection();
    let paths;
    try {
        const [rows, cards] = await Promise.all([getPaths(), getCourseCards()]);
        paths = buildPathViews(rows, cards);
    } catch (error) {
        console.error('[landing] paths failed', { name: error?.name, status: error?.status });
        return <SectionError title={t.error} />;
    }
    if (!paths.length) return <EmptyState title={t.empty} className="rounded-control border border-line bg-surface" />;
    return <PathTabs paths={paths} />;
}

export function PathsSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-5">
            <span className="sr-only">{t.loading}</span>
            <Skeleton width={360} height={50} rounded="rounded-control-sm" />
            <div className="flex flex-col gap-7 rounded-control border border-line bg-surface p-5 sm:p-8">
                <div className="flex flex-col gap-2">
                    <Skeleton width="40%" height={28} />
                    <Skeleton width="25%" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                    {Array.from({ length: 5 }, (_, i) => (
                        <div key={i} className={cx('flex flex-col gap-3.5', i > 0 && 'max-sm:hidden')}>
                            <Skeleton width={28} height={28} rounded="rounded-pill" className="mx-auto" />
                            <Skeleton height={218} rounded="rounded-control-sm" />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

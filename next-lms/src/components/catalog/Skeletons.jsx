import Skeleton from '@/components/ui/Skeleton';
import { cx } from '@/components/ui/cx';
import { CONTAINER } from './layoutClasses';
import { c } from './strings';

/** One course card placeholder (B1.1c 472:15014): cover block + three bars. */
export function CourseCardSkeleton() {
    return (
        <div className="flex h-[300px] min-w-0 flex-col overflow-hidden rounded-control-sm border border-line bg-surface">
            <Skeleton height={159} rounded="rounded-none" className="w-full" />
            <div className="flex flex-col gap-3 px-4 pb-4 pt-3.5">
                <Skeleton width="34%" height={12} />
                <Skeleton width="84%" height={18} />
                <Skeleton width="60%" height={8} />
            </div>
        </div>
    );
}

/** Grid of card placeholders; announced once to screen readers. */
export function CardGridSkeleton({ count = 6, label = c.loadingCourses, columns = 'sm:grid-cols-2 lg:grid-cols-3' }) {
    return (
        <div role="status" aria-busy="true" aria-label={label} className={cx('grid grid-cols-1 gap-x-7 gap-y-7', columns)}>
            {Array.from({ length: count }, (_, i) => (
                <CourseCardSkeleton key={i} />
            ))}
        </div>
    );
}

/** Results column while loading: count bar, sort pill, 6 cards (B1.1c). */
export function ResultsSkeleton() {
    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-center justify-between gap-4" aria-hidden="true">
                <Skeleton width={98} height={28} rounded="rounded-control-sm" />
                <Skeleton width={126} height={44} rounded="rounded-pill" />
            </div>
            <CardGridSkeleton />
        </div>
    );
}

/** Whole catalogue body before the first data arrives (Suspense fallback). */
export function CatalogPageSkeleton() {
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-6 sm:gap-12 sm:pb-[88px] sm:pt-10')}>
            <div className="flex flex-col gap-5">
                <h1 className="m-0 text-h2 text-ink sm:text-h1">{c.catalogTitle}</h1>
                <Skeleton height={66} rounded="rounded-control" className="w-full" />
                <div className="flex gap-2 overflow-hidden" aria-hidden="true">
                    {[74, 99, 116, 105, 84].map((w) => (
                        <Skeleton key={w} width={w} height={36} rounded="rounded-pill" className="shrink-0" />
                    ))}
                </div>
            </div>
            <div className="flex gap-8">
                <div className="hidden w-[264px] shrink-0 flex-col gap-3 lg:flex" aria-hidden="true">
                    {[40, 120, 100, 90, 40, 140, 110].map((w, i) => (
                        <Skeleton key={i} width={w} height={14} />
                    ))}
                </div>
                <div className="min-w-0 flex-1">
                    <ResultsSkeleton />
                </div>
            </div>
        </div>
    );
}

/** /search before the first data arrives. */
export function SearchPageSkeleton() {
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:pt-8')}>
            <Skeleton height={62} rounded="rounded-pill" className="w-full" />
            <div className="flex flex-col gap-6">
                <Skeleton width={260} height={30} rounded="rounded-control-sm" />
                <div className="flex gap-2" aria-hidden="true">
                    {[90, 80, 120, 80].map((w, i) => (
                        <Skeleton key={i} width={w} height={36} rounded="rounded-pill" className="shrink-0" />
                    ))}
                </div>
                <CardGridSkeleton count={4} label={c.loadingResults} columns="sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" />
            </div>
        </div>
    );
}

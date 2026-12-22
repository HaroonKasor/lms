import { Skeleton } from '@/components/ui';
import { m } from './strings';

/** Loading rows for B2.2: same frame as the list so nothing jumps when data lands. */
export function CourseListSkeleton({ rows = 4 }) {
    return (
        <div aria-busy="true" className="overflow-hidden rounded-control border border-line bg-surface">
            <span className="sr-only">{m.loadingLabel}</span>
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex flex-col gap-4 border-t border-line-subtle px-4 py-4 first:border-t-0 sm:px-6 sm:py-5 xl:flex-row xl:items-center xl:gap-6">
                    <div className="flex min-w-0 flex-1 items-start gap-4 xl:items-center xl:gap-6">
                        <Skeleton className="h-[68px] w-[120px] shrink-0 sm:h-[90px] sm:w-40" height={null} rounded="rounded-control-sm" />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                            <Skeleton width="60%" height={18} />
                            <Skeleton width="40%" />
                            <Skeleton width="30%" />
                        </div>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_150px_auto] sm:gap-6 xl:contents">
                        <div className="col-span-2 flex flex-col gap-2 sm:col-span-1 xl:w-[220px]">
                            <Skeleton height={8} rounded="rounded-pill" />
                            <Skeleton width="50%" />
                        </div>
                        <div className="flex flex-col gap-2 xl:w-[168px]">
                            <Skeleton width={64} height={12} />
                            <Skeleton width={96} />
                        </div>
                        <div className="flex justify-end gap-2 xl:w-[170px]">
                            <Skeleton width={104} height={40} rounded="rounded-pill" />
                            <Skeleton width={40} height={40} rounded="rounded-pill" />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

/** Whole-page fallback while the server reads the learner's courses. */
export default function MyCoursesSkeleton() {
    return (
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 pb-16 pt-8 sm:px-10 sm:pb-[88px] sm:pt-10 xl:px-[120px]">
            <h1 className="m-0 text-h1 text-ink">{m.pageTitle}</h1>
            <div aria-hidden="true" className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
                <div className="flex flex-1 gap-6 border-b border-line pb-3.5 pt-3.5">
                    {[88, 64, 72, 80].map((w) => <Skeleton key={w} width={w} height={20} />)}
                </div>
                <Skeleton className="w-full lg:w-[220px]" height={44} rounded="rounded-pill" />
            </div>
            <CourseListSkeleton />
        </div>
    );
}

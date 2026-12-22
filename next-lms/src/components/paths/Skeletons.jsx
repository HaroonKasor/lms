import Skeleton from '@/components/ui/Skeleton';
import { cx } from '@/components/ui/cx';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { p } from './strings';

function PathCardSkeleton() {
    return (
        <div className="flex h-[202px] flex-col gap-3 rounded-control-sm border border-line bg-surface p-5">
            <Skeleton width={72} height={20} rounded="rounded-pill" />
            <Skeleton width="70%" height={20} />
            <Skeleton width="85%" height={12} />
            <Skeleton width="50%" height={12} />
            <Skeleton height={40} rounded="rounded-pill" className="mt-auto w-full" />
        </div>
    );
}

/** B3.1 while loading: title, chips and six card placeholders. */
export function PathsListSkeleton() {
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:gap-8 sm:pt-10')}>
            <h1 className="m-0 text-h2 text-ink sm:text-h1">{p.listTitle}</h1>
            <div className="flex gap-2 overflow-hidden" aria-hidden="true">
                {[74, 99, 116, 84].map((w) => (
                    <Skeleton key={w} width={w} height={36} rounded="rounded-pill" className="shrink-0" />
                ))}
            </div>
            <div role="status" aria-busy="true" aria-label={p.loading} className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                    <PathCardSkeleton key={i} />
                ))}
            </div>
        </div>
    );
}

/** B3.3 while loading: hero text, cover grid and course rows. */
export function PathDetailSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={p.loading} className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-8')}>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,616px)_minmax(0,1fr)] lg:gap-16">
                <div className="flex flex-col gap-5">
                    <Skeleton width={109} height={24} rounded="rounded-pill" />
                    <Skeleton width="80%" height={48} rounded="rounded-control-sm" />
                    <Skeleton width="65%" height={16} />
                    <Skeleton height={56} rounded="rounded-control-sm" className="w-full" />
                    <Skeleton width={140} height={44} rounded="rounded-pill" />
                </div>
                <div className="hidden grid-cols-2 gap-3 sm:grid">
                    {Array.from({ length: 4 }, (_, i) => (
                        <Skeleton key={i} height={143} rounded="rounded-control-sm" className="w-full" />
                    ))}
                </div>
            </div>
            {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} height={124} rounded="rounded-control-sm" className="w-full" />
            ))}
        </div>
    );
}

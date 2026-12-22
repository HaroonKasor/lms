import { Skeleton } from '@/components/ui';
import { h } from './strings';

const PANEL = 'rounded-panel border border-line bg-surface';

/** Grey frame of the continue hero (B2.1c, 471:14704). */
export function HeroSkeleton() {
    return (
        <div aria-hidden="true" className={`${PANEL} flex flex-col overflow-hidden sm:flex-row`}>
            <Skeleton className="aspect-video w-full sm:aspect-auto sm:min-h-[236px] sm:w-2/5" height={null} rounded="rounded-none" />
            <div className="flex flex-1 flex-col gap-3 p-6">
                <Skeleton width="35%" />
                <Skeleton width="70%" height={22} />
                <Skeleton width="55%" />
                <Skeleton width="90%" height={6} rounded="rounded-pill" />
                <Skeleton width={104} height={40} rounded="rounded-pill" />
            </div>
        </div>
    );
}

/** Grey frame of the weekly learning-time card. */
export function WeeklySkeleton() {
    return (
        <div aria-hidden="true" className={`${PANEL} flex flex-col gap-3 p-6`}>
            <Skeleton width="45%" />
            <Skeleton width="55%" height={28} />
            <div className="mt-2 grid flex-1 grid-cols-7 items-end gap-2">
                {[40, 62, 26, 52, 14, 14, 14].map((height, i) => <Skeleton key={i} height={height} rounded="rounded-tag" />)}
            </div>
        </div>
    );
}

/** Grey frame of the path timeline. */
export function PathSkeleton() {
    return (
        <div aria-hidden="true" className={`${PANEL} flex flex-col gap-5 p-6`}>
            <Skeleton width={160} height={20} />
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="flex flex-col gap-2">
                        <Skeleton width={28} height={28} rounded="rounded-pill" />
                        <Skeleton width="70%" />
                        <Skeleton width="50%" />
                    </div>
                ))}
            </div>
        </div>
    );
}

/** Grey frame of a row of four course cards. */
export function CardsSkeleton() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-4">
            <Skeleton width={120} height={20} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
                {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex flex-col overflow-hidden rounded-control-sm border border-line">
                        <Skeleton className="h-[159px] w-full" height={null} rounded="rounded-none" />
                        <div className="flex flex-col gap-2 p-4">
                            <Skeleton width="40%" />
                            <Skeleton width="80%" height={18} />
                            <Skeleton width="60%" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

/** Grey frame of a list panel (tasks, certificates). */
export function ListPanelSkeleton({ rows = 3 }) {
    return (
        <div aria-hidden="true" className={`${PANEL} flex min-w-0 flex-col gap-4 p-5 sm:p-6`}>
            <Skeleton width={140} height={20} />
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                    <Skeleton width={40} height={40} rounded="rounded-control-sm" />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <Skeleton width="60%" />
                        <Skeleton width="40%" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/** B2.1c (471:14704): the dashboard's frame in grey bars while data loads. */
export default function DashboardSkeleton() {
    return (
        <div aria-busy="true" className="mx-auto flex w-full max-w-[1440px] flex-col gap-10 px-4 pb-16 pt-8 sm:gap-12 sm:px-10 sm:pt-10 xl:px-[120px]">
            <span className="sr-only">{h.loadingLabel}</span>
            <div aria-hidden="true" className="flex flex-col gap-6">
                <Skeleton width={200} height={28} />
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <HeroSkeleton />
                    <WeeklySkeleton />
                </div>
            </div>
            <PathSkeleton />
            <CardsSkeleton />
        </div>
    );
}

import { Skeleton } from '@/components/ui';
import { DetailBreadcrumb } from './sections';
import { s } from './strings';

/** B1.3h loading (Figma 452:14786): hero bars on the left, card on the right. */
export default function DetailSkeleton({ course = null }) {
    return (
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-16 sm:px-6 xl:px-0">
            <div className="py-3">{course ? <DetailBreadcrumb course={course} /> : <Skeleton width={260} height={14} />}</div>
            <div aria-busy="true" aria-label={s.loading} className="grid grid-cols-1 gap-10 pt-4 lg:grid-cols-[minmax(0,1fr)_384px] lg:gap-14">
                <div className="flex flex-col gap-5 border-b border-line-subtle pb-9">
                    <Skeleton width={98} height={24} />
                    <Skeleton width="68%" height={50} rounded="rounded-control-sm" />
                    <Skeleton width="50%" height={50} rounded="rounded-control-sm" />
                    <Skeleton width="84%" height={18} />
                    <Skeleton width="100%" height={42} rounded="rounded-control-sm" />
                    <Skeleton width={256} height={18} />
                    <div className="flex items-center gap-3">
                        <Skeleton width={40} height={40} rounded="rounded-pill" />
                        <Skeleton width={118} height={34} rounded="rounded-control-sm" />
                    </div>
                </div>
                <div className="flex flex-col gap-4 rounded-control border border-line bg-surface p-5 shadow-elev-md">
                    <Skeleton width="100%" height={190} rounded="rounded-control-sm" />
                    <Skeleton width={78} height={28} />
                    <Skeleton width="100%" height={44} rounded="rounded-control-sm" />
                    <Skeleton width="100%" height={64} rounded="rounded-control-sm" />
                    <Skeleton width="88%" />
                    <Skeleton width="76%" />
                    <Skeleton width="82%" />
                </div>
            </div>
        </div>
    );
}

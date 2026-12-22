import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Award, Check } from 'lucide-react';
import { buttonClasses, cx } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import Skeleton from '@/components/ui/Skeleton';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { formatMinutes } from '@/components/ui/format';
import AiFinder from './AiFinder';
import SectionError from './SectionError';
import { getFinderPreview } from './landingData';
import { AiTag, CONTAINER } from './parts';
import { landingStrings } from './strings';

const h = landingStrings.hero;
const p = landingStrings.preview;

/** 1 · Hero (Figma 402:11207): headline, AI finder, idle answer preview, facts row. */
export default function Hero() {
    const title = (
        <h1 id="landing-title" className="m-0 text-[32px] font-semibold leading-[48px] text-ink sm:text-[48px] sm:leading-[72px]">
            <span className="block">
                <span className="text-brand">{h.titleAccent}</span>
                {h.titleRest}
            </span>
            <span className="block">{h.titleLine2}</span>
            <span className="block">{h.titleLine3}</span>
        </h1>
    );

    return (
        <section aria-labelledby="landing-title" className={cx(CONTAINER, 'flex flex-col gap-10 pb-12 pt-10 sm:pt-[72px] lg:pb-[72px]')}>
            <AiFinder
                title={title}
                preview={
                    <Suspense fallback={<PreviewSkeleton />}>
                        <FinderPreview />
                    </Suspense>
                }
            />
            <ul aria-label={h.factsLabel} className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-3 border-t border-line p-0 pt-5 sm:grid-cols-2 lg:grid-cols-4">
                {h.facts.map((fact) => (
                    <li key={fact} className="flex items-center gap-2.5 text-h4 text-ink">
                        <Check aria-hidden="true" size={20} className="shrink-0 text-brand" />
                        {fact}
                    </li>
                ))}
            </ul>
        </section>
    );
}

const CARD = 'flex min-h-[426px] w-full flex-col gap-3.5 rounded-control border border-line-strong bg-surface p-5 shadow-elev-lg';

function PreviewSkeleton() {
    return (
        <div aria-busy="true" className={CARD}>
            <span className="sr-only">{p.label}</span>
            <div className="flex justify-end">
                <Skeleton width="60%" height={44} rounded="rounded-control" />
            </div>
            <Skeleton width="45%" height={22} />
            {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex h-14 items-center gap-3.5">
                    <Skeleton width={28} height={28} rounded="rounded-pill" />
                    <Skeleton width={72} height={40} rounded="rounded-tag" />
                    <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton width="70%" />
                        <Skeleton width="35%" height={12} />
                    </div>
                </div>
            ))}
            <div className="mt-auto">
                <Skeleton width={124} height={44} rounded="rounded-pill" />
            </div>
        </div>
    );
}

function TimelineDot({ index, rows, certificate = false }) {
    return (
        <span aria-hidden="true" className="relative h-full w-7 shrink-0">
            {index > 0 ? <span className="absolute left-[13px] top-0 h-1/2 w-0.5 bg-brand-line" /> : null}
            {index < rows - 1 ? <span className="absolute bottom-0 left-[13px] h-1/2 w-0.5 bg-brand-line" /> : null}
            <span
                className={cx(
                    'absolute left-0 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-pill text-body-sm font-medium',
                    certificate ? 'border-2 border-brand bg-surface text-brand' : 'bg-brand text-on-brand',
                )}
            >
                {certificate ? <Award size={16} /> : index + 1}
            </span>
        </span>
    );
}

/** Idle answer card (Figma 424:12315), built from a real published path. */
async function FinderPreview() {
    let data;
    try {
        data = await getFinderPreview();
    } catch (error) {
        console.error('[landing] finder preview failed', { name: error?.name, status: error?.status });
        return (
            <div className={cx(CARD, 'justify-center')}>
                <SectionError title={landingStrings.paths.error} />
            </div>
        );
    }
    if (!data) return null;

    const rows = data.courses.length + (data.certificate ? 1 : 0);

    return (
        <section aria-label={p.label} className={CARD}>
            {data.question ? (
                <div className="flex justify-end">
                    <p className="m-0 max-w-full rounded-control rounded-tr-tag border border-brand-tint bg-brand-soft px-3.5 py-2.5 text-body text-ink">{data.question}</p>
                </div>
            ) : null}
            <div className="flex items-center gap-2.5">
                <AiTag />
                <p className="m-0 text-body font-semibold text-ink tabular-nums">{p.heading(data.totalCount, formatMinutes(data.totalMinutes))}</p>
            </div>
            <ol className="m-0 flex list-none flex-col p-0">
                {data.courses.map((course, index) => (
                    <li key={course.id} className="flex h-14 items-center gap-3.5">
                        <TimelineDot index={index} rows={rows} />
                        <Link
                            href={`/courses/${course.id}`}
                            className={cx('group flex min-w-0 flex-1 items-center gap-3.5 rounded-tag', colorTransition, focusRing)}
                        >
                            <Cover src={course.coverUrl} sizes="72px" className="h-10 w-[72px] shrink-0 rounded-tag" />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="truncate text-body font-semibold text-ink group-hover:text-brand-strong">{course.title}</span>
                                {formatMinutes(course.estimatedMinutes) ? (
                                    <span className="text-body-sm text-ink-2">{formatMinutes(course.estimatedMinutes)}</span>
                                ) : null}
                            </span>
                        </Link>
                    </li>
                ))}
                {data.certificate ? (
                    <li className="flex h-14 items-center gap-3.5">
                        <TimelineDot index={rows - 1} rows={rows} certificate />
                        <Image src="/landing/certificate-thumb.png" alt="" width={72} height={40} className="h-10 w-[72px] shrink-0 rounded-tag" />
                        <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{p.certificate}</span>
                    </li>
                ) : null}
            </ol>
            <div className="mt-auto flex flex-wrap items-center gap-4">
                {data.pathId ? (
                    <Link href={`/paths/${data.pathId}`} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                        {p.startPath}
                    </Link>
                ) : null}
                <Link href="/courses" className={cx('inline-flex min-h-11 items-center rounded-tag text-body font-semibold text-brand-strong', colorTransition, focusRing, 'ui-hover:text-ink')}>
                    {p.otherCourses}
                </Link>
            </div>
        </section>
    );
}

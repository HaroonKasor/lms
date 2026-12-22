import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { Avatar, EmptyState, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { formatNumber } from '@/components/ui/format';
import SectionError from './SectionError';
import { getInstructorCards, getReviewHighlight } from './landingData';
import { CONTAINER, SectionHead } from './parts';
import { landingStrings } from './strings';

const ins = landingStrings.instructors;
const rv = landingStrings.reviews;

/** 7 · ผู้สอน (406:11815): instructors of public courses, most courses first. */
export function InstructorsSection() {
    return (
        <section aria-labelledby="landing-instructors" className={cx(CONTAINER, 'flex flex-col gap-8 py-16 lg:py-24')}>
            <SectionHead id="landing-instructors" title={ins.title} link={{ href: '/search?type=instructors', label: ins.seeAll }} />
            <Suspense fallback={<CardsSkeleton label={ins.loading} height={256} />}>
                <InstructorsContent />
            </Suspense>
        </section>
    );
}

export async function InstructorsContent() {
    await connection();
    let people;
    try {
        people = await getInstructorCards();
    } catch (error) {
        console.error('[landing] instructors failed', { name: error?.name, code: error?.code });
        return <SectionError title={ins.error} />;
    }
    if (!people.length) return <EmptyState title={ins.empty} />;
    // Fewer than four people: wide cards (photo beside the text) so one real
    // instructor does not sit in a quarter-width column next to empty space.
    const wide = people.length < 4;
    return (
        <ul className={cx('m-0 grid list-none grid-cols-1 gap-6 p-0', wide ? 'md:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4')}>
            {people.map((person) => (
                <li key={person.id} className="flex min-w-0">
                    <Link
                        href={`/instructors/${person.id}`}
                        className={cx(
                            'group flex w-full flex-col items-start gap-3 rounded-control border border-line bg-surface p-6',
                            wide && 'sm:grid sm:grid-cols-[64px_minmax(0,1fr)] sm:gap-x-5 sm:[&>*:not(:first-child)]:col-start-2 sm:[&>*:first-child]:row-span-5',
                            colorTransition,
                            focusRing,
                            'ui-hover:border-line-strong',
                        )}
                    >
                        <Avatar src={person.avatarUrl} name={person.name} size="xl" className="border border-brand-tint" />
                        <h3 className="m-0 text-h4 text-ink group-hover:text-brand-strong">{person.name}</h3>
                        {person.headline ? <p className="m-0 text-body-sm text-ink-2">{person.headline}</p> : null}
                        {person.tags.length ? (
                            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                                {person.tags.map((tag) => (
                                    <li key={tag} className="rounded-pill border border-line bg-subtle px-2.5 py-[3px] text-caption font-medium text-ink-2">
                                        {tag}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        <span className="mt-auto text-body-sm font-medium text-brand-strong tabular-nums">{ins.courses(person.courseCount)}</span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

/** 8 · เสียงจากผู้เรียน (406:11868): real public reviews of one popular course + its numbers. */
export function ReviewsSection() {
    return (
        <section aria-labelledby="landing-reviews" className="bg-subtle">
            <div className={cx(CONTAINER, 'flex flex-col gap-8 py-16 lg:py-24')}>
                <SectionHead id="landing-reviews" title={rv.title} />
                <Suspense fallback={<CardsSkeleton label={rv.loading} height={236} columns={3} />}>
                    <ReviewsContent />
                </Suspense>
            </div>
        </section>
    );
}

export async function ReviewsContent() {
    await connection();
    let data;
    try {
        data = await getReviewHighlight();
    } catch (error) {
        console.error('[landing] reviews failed', { name: error?.name, status: error?.status });
        return <SectionError title={rv.error} />;
    }
    const average = data.summary ? data.summary.average.toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
    return (
        <>
            {data.quotes.length ? (
                <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-3">
                    {data.quotes.map((quote) => (
                        <li key={quote.id} className="flex min-w-0">
                            <figure className="m-0 flex w-full flex-col gap-6 rounded-control border border-line bg-surface p-6 sm:p-7">
                                {/* Reviewer text, rendered as plain text. */}
                                <blockquote className="m-0 flex-1 break-words text-body-lg text-ink">{`“${quote.comment}”`}</blockquote>
                                <figcaption className="flex items-center gap-3 pt-2">
                                    <Avatar src={quote.avatarUrl} name={quote.name} size="lg" className="border border-brand-tint" />
                                    <span className="min-w-0 truncate text-body font-semibold text-ink">{quote.name}</span>
                                </figcaption>
                            </figure>
                        </li>
                    ))}
                </ul>
            ) : (
                <EmptyState title={rv.empty} className="rounded-control border border-line bg-surface" />
            )}
            <dl aria-label={rv.numbersLabel} className="m-0 grid grid-cols-1 gap-6 border-t border-line-strong pt-6 sm:grid-cols-3">
                {data.course ? (
                    <>
                        <Stat value={formatNumber(data.summary.count)} label={rv.reviewCount(data.course.title)} />
                        <Stat value={rv.averageValue(average)} label={rv.average} />
                    </>
                ) : null}
                <Stat value={formatNumber(data.openCourses)} label={rv.openCourses} />
            </dl>
        </>
    );
}

function Stat({ value, label }) {
    return (
        <div className="flex min-w-0 flex-col-reverse gap-0.5">
            <dt className="text-body text-ink-2">{label}</dt>
            <dd className="m-0 text-h1 text-ink tabular-nums">{value}</dd>
        </div>
    );
}

function CardsSkeleton({ label, height, columns = 4 }) {
    return (
        <div aria-busy="true" className={cx('grid grid-cols-1 gap-6 sm:grid-cols-2', columns === 4 ? 'lg:grid-cols-4' : 'md:grid-cols-3')}>
            <span className="sr-only">{label}</span>
            {Array.from({ length: columns }, (_, i) => (
                <Skeleton key={i} height={height} rounded="rounded-control" className={i > 0 ? 'max-sm:hidden' : undefined} />
            ))}
        </div>
    );
}

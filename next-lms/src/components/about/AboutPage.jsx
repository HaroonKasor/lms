import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { connection } from 'next/server';
import { buttonClasses, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { formatNumber } from '@/components/ui/format';
import SectionError from '@/components/landing/SectionError';
import { CONTAINER } from '@/components/landing/parts';
import { getCourseCards } from '@/components/landing/landingData';
import { aboutStrings as a } from './strings';

/** Left title / right content row with a top divider (Figma about sections). */
function Row({ id, title, children, className }) {
    return (
        <section aria-labelledby={id} className={cx('border-t border-line', className)}>
            <div className={cx(CONTAINER, 'flex flex-col gap-6 py-12 lg:flex-row lg:gap-20 lg:py-14')}>
                <h2 id={id} className="m-0 text-h3 text-ink lg:w-[300px] lg:shrink-0 lg:text-h2">
                    {title}
                </h2>
                <div className="min-w-0 flex-1">{children}</div>
            </div>
        </section>
    );
}

/** About GoSkillUp (Figma 438:13062). Fixed copy; the numbers are live. */
export default function AboutPage() {
    return (
        <>
            <section aria-labelledby="about-title" className={cx(CONTAINER, 'flex flex-col items-center gap-10 py-12 lg:flex-row lg:gap-20 lg:py-[72px]')}>
                <div className="flex min-w-0 flex-1 flex-col gap-7">
                    <h1 id="about-title" className="m-0 text-[32px] font-semibold leading-[48px] tracking-[-0.01em] text-ink sm:text-[48px] sm:leading-[60px]">
                        {a.heroLines.map((line) => (
                            <span key={line} className="block">
                                {line}
                            </span>
                        ))}
                    </h1>
                    <p className="m-0 max-w-[520px] text-body-lg text-ink-2">{a.heroBody}</p>
                    <div className="flex flex-wrap gap-3">
                        <Link href="/courses" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                            {a.allCourses}
                        </Link>
                        <Link href="/verify" className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'border-line shadow-none')}>
                            {a.verify}
                        </Link>
                    </div>
                </div>
                <div className="w-full max-w-[456px] shrink-0 overflow-hidden rounded-control-sm shadow-elev-lg">
                    <Image src="/about/certificate.png" alt={a.certificateAlt} width={456} height={322} priority sizes="(max-width: 640px) 90vw, 456px" className="h-auto w-full" />
                </div>
            </section>

            <Row id="about-why" title={a.why.title}>
                <div className="flex max-w-[620px] flex-col gap-4 text-body-lg text-ink-2">
                    {a.why.paragraphs.map((p) => (
                        <p key={p} className="m-0">
                            {p}
                        </p>
                    ))}
                </div>
            </Row>

            <Row id="about-values" title={a.values.title}>
                <dl className="m-0 border-t border-line">
                    {a.values.items.map((item) => (
                        <div key={item.title} className="flex flex-col gap-1 border-b border-line py-5 sm:flex-row sm:gap-8">
                            <dt className="text-body-lg font-semibold text-ink sm:w-[240px] sm:shrink-0">{item.title}</dt>
                            <dd className="m-0 text-body text-ink-2">{item.body}</dd>
                        </div>
                    ))}
                </dl>
            </Row>

            <Row id="about-compare" title={a.compare.title}>
                <Comparison />
            </Row>

            <Suspense fallback={<StatsSkeleton />}>
                <Stats />
            </Suspense>

            <Row id="about-now" title={a.now.title}>
                <ul className="m-0 list-none border-t border-line p-0">
                    {a.now.items.map((item) => (
                        <li key={item.title} className="flex items-center gap-4 border-b border-line py-4">
                            <span className="min-w-0 flex-1 text-body-lg font-medium text-ink">{item.title}</span>
                            <span className={cx('shrink-0 rounded-pill px-2.5 py-0.5 text-caption font-medium', item.tone === 'brand' ? 'bg-brand-soft text-brand-strong' : 'bg-muted text-ink-2')}>{item.status}</span>
                        </li>
                    ))}
                </ul>
            </Row>

            <Row id="about-help" title={a.help.title} className="pb-6">
                <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-3">
                    {a.help.items.map((item) => (
                        <li key={item.href} className="flex">
                            <Link href={item.href} className={cx('group flex w-full flex-col gap-1 rounded-control-sm border border-line bg-surface p-5', colorTransition, focusRing, 'ui-hover:border-line-strong')}>
                                <span className="inline-flex items-center gap-1.5 text-body font-semibold text-brand-strong">
                                    {item.title}
                                    <ArrowRight aria-hidden="true" size={16} />
                                </span>
                                <span className="text-body-sm text-ink-2">{item.body}</span>
                            </Link>
                        </li>
                    ))}
                </ul>
            </Row>
        </>
    );
}

function Comparison() {
    const c = a.compare;
    return (
        <>
            {/* 768px and up: the Figma table. */}
            <div className="hidden overflow-hidden rounded-control border border-line md:block">
                <table className="w-full border-collapse text-left text-body">
                    <thead>
                        <tr className="border-b border-line">
                            <th scope="col" className="w-[24%] px-5 py-3 font-medium">
                                <span className="sr-only">{c.topic}</span>
                            </th>
                            <th scope="col" className="w-[38%] bg-brand-soft px-5 py-3 font-semibold text-brand-strong">
                                {c.us}
                            </th>
                            <th scope="col" className="w-[38%] px-5 py-3 font-medium text-ink-2">
                                {c.others}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {c.rows.map((row) => (
                            <tr key={row.topic} className="border-b border-line last:border-b-0">
                                <th scope="row" className="px-5 py-4 align-top font-semibold text-ink">
                                    {row.topic}
                                </th>
                                <td className="bg-brand-soft px-5 py-4 align-top font-medium text-ink">
                                    <span className="flex gap-2">
                                        <Check aria-hidden="true" size={16} className="mt-[3px] shrink-0 text-brand" />
                                        {row.us}
                                    </span>
                                </td>
                                <td className="px-5 py-4 align-top text-ink-2">{row.others}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {/* Phones: one card per row (ui rules §8). */}
            <ul className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
                {c.rows.map((row) => (
                    <li key={row.topic} className="flex flex-col gap-2 rounded-control-sm border border-line p-4">
                        <p className="m-0 text-body font-semibold text-ink">{row.topic}</p>
                        <p className="m-0 flex gap-2 rounded-tag bg-brand-soft px-3 py-2 text-body font-medium text-ink">
                            <Check aria-hidden="true" size={16} className="mt-[3px] shrink-0 text-brand" />
                            <span>
                                <span className="sr-only">{`${c.us}: `}</span>
                                {row.us}
                            </span>
                        </p>
                        <p className="m-0 text-body-sm text-ink-2">
                            <span className="font-medium">{`${c.others}: `}</span>
                            {row.others}
                        </p>
                    </li>
                ))}
            </ul>
        </>
    );
}

/** Live numbers (Figma marked its numbers as samples; these come from the public catalogue). */
async function Stats() {
    await connection();
    let cards;
    try {
        cards = await getCourseCards();
    } catch {
        return (
            <div className={cx(CONTAINER, 'border-t border-line py-10')}>
                <SectionError title={a.stats.failed} />
            </div>
        );
    }
    const enrollments = cards.reduce((sum, card) => sum + (Number(card.enrollmentCount) || 0), 0);
    return (
        <section aria-label={a.stats.label} className="border-t border-line">
            <dl className={cx(CONTAINER, 'm-0 grid grid-cols-2 gap-6 py-12')}>
                <Stat value={formatNumber(cards.length)} label={a.stats.courses} />
                <Stat value={formatNumber(enrollments)} label={a.stats.enrollments} />
            </dl>
        </section>
    );
}

function Stat({ value, label }) {
    return (
        <div className="flex flex-col-reverse gap-1 sm:border-l sm:border-line sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
            <dt className="text-body-sm text-ink-3">{label}</dt>
            <dd className="m-0 text-stat text-ink tabular-nums">{value}</dd>
        </div>
    );
}

function StatsSkeleton() {
    return (
        <div aria-busy="true" className={cx(CONTAINER, 'grid grid-cols-2 gap-6 border-t border-line py-12')}>
            <Skeleton height={64} />
            <Skeleton height={64} />
        </div>
    );
}

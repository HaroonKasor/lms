'use client';

import Link from 'next/link';
import { Award, Check, Clock, Gauge, Layers, QrCode } from 'lucide-react';
import { Breadcrumb, Cover, LEVEL_LABELS, formatMinutes } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { BRAND_TEXT_BUTTON, CONTAINER } from '@/components/catalog/layoutClasses';
import PathEnroll from './PathEnroll';
import PathFaq from './PathFaq';
import { p } from './strings';

const SECTION = 'border-t border-line-subtle py-10 sm:py-14';

/** B3.3 path detail (445:13860); the hero CTA covers B3.3b / B3.3c. */
export default function PathDetail({ path, progress, signedIn }) {
    const covers = path.courses.slice(0, 4);
    const completed = new Set(progress?.completedIds || []);
    const level = LEVEL_LABELS[path.level];

    return (
        <div className="flex flex-col">
            <div className={cx(CONTAINER, 'pt-5')}>
                <Breadcrumb items={[{ href: '/paths', label: p.breadcrumbAll }, { label: path.title }]} includesCurrent />
            </div>

            <section aria-labelledby="path-title" className={cx(CONTAINER, 'grid gap-10 pb-12 pt-8 lg:grid-cols-[minmax(0,616px)_minmax(0,1fr)] lg:gap-16 lg:pb-14 lg:pt-10')}>
                <div className="flex min-w-0 flex-col gap-5">
                    <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{p.tag}</span>
                    <h1 id="path-title" className="m-0 break-words text-[32px] font-semibold leading-[48px] text-ink sm:text-[48px] sm:leading-[72px]">
                        {path.title}
                    </h1>
                    {path.outcomeLine || path.description ? <p className="m-0 text-body-lg text-ink-2">{path.outcomeLine || path.description}</p> : null}
                    <ul aria-label={p.facts} className="m-0 flex list-none flex-wrap gap-x-7 gap-y-2 border-y border-line-subtle p-0 py-4 text-body text-ink">
                        <Fact icon={Layers}>{p.courses(path.courseCount)}</Fact>
                        {path.estimatedMinutes ? <Fact icon={Clock}>{formatMinutes(path.estimatedMinutes)}</Fact> : null}
                        {level ? <Fact icon={Gauge}>{path.level === 'all' ? level : p.levelFact(level)}</Fact> : null}
                        {path.hasCertificate ? <Fact icon={Award}>{p.hasCertificate}</Fact> : null}
                    </ul>
                    <PathEnroll pathId={path.id} courses={path.courses} progress={progress} signedIn={signedIn} hasCertificate={path.hasCertificate} />
                </div>
                {covers.length ? (
                    <div aria-hidden="true" className="hidden grid-cols-2 gap-3 self-center sm:grid">
                        {covers.map((course) => (
                            <Cover key={course.id} src={course.coverUrl} sizes="(max-width: 1024px) 50vw, 260px" className="aspect-[254/143] w-full rounded-control-sm" />
                        ))}
                    </div>
                ) : null}
            </section>

            <section aria-labelledby="path-courses" className={SECTION}>
                <div className={cx(CONTAINER, 'flex flex-col gap-7')}>
                    <h2 id="path-courses" className="m-0 text-h2 text-ink">
                        {p.coursesTitle}
                    </h2>
                    <ol className="m-0 flex list-none flex-col p-0">
                        {path.courses.map((course, index) => (
                            <Step key={course.id} index={index} last={!path.hasCertificate && index === path.courses.length - 1}>
                                <CourseRow course={course} done={completed.has(course.id)} />
                            </Step>
                        ))}
                        {path.hasCertificate ? (
                            <Step award last>
                                <div className="flex min-w-0 flex-col gap-1 rounded-control-sm border border-line bg-surface px-4 py-3.5 sm:px-5">
                                    <p className="m-0 text-h4 text-ink">{p.pathCertificate}</p>
                                    <p className="m-0 text-body-sm text-ink-2">{p.pathCertificateNote(path.courseCount)}</p>
                                </div>
                            </Step>
                        ) : null}
                    </ol>
                </div>
            </section>

            {path.hasCertificate ? (
                <section aria-labelledby="path-cert" className={SECTION}>
                    <div className={cx(CONTAINER, 'flex flex-col gap-7')}>
                        <h2 id="path-cert" className="m-0 text-h2 text-ink">
                            {p.certSectionTitle}
                        </h2>
                        <div className="grid items-center gap-8 lg:grid-cols-[520px_minmax(0,1fr)] lg:gap-14">
                            <CertificatePreview title={path.title} />
                            <ul className="m-0 flex list-none flex-col gap-4 p-0">
                                {p.certPoints.map((point) => (
                                    <li key={point} className="flex items-start gap-3 text-body-lg text-ink">
                                        <Check aria-hidden="true" size={20} className="mt-[3px] shrink-0 text-brand" />
                                        {point}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </section>
            ) : null}

            <section aria-labelledby="path-faq" className={cx(SECTION, 'pb-16 sm:pb-[88px]')}>
                <div className={cx(CONTAINER, 'flex flex-col gap-7')}>
                    <h2 id="path-faq" className="m-0 text-h2 text-ink">
                        {p.faqTitle}
                    </h2>
                    <PathFaq items={p.faq(path.courseCount, path.hasCertificate)} />
                </div>
            </section>
        </div>
    );
}

function Fact({ icon: Icon, children }) {
    return (
        <li className="inline-flex items-center gap-2">
            <Icon aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />
            {children}
        </li>
    );
}

/** Timeline step (445:13941): 36px numbered circle on a blue/300 rail. */
function Step({ index, award = false, last = false, children }) {
    return (
        <li className="relative grid grid-cols-[36px_minmax(0,1fr)] gap-3 py-3 sm:gap-5">
            <span aria-hidden="true" className={cx('absolute left-[17px] w-0.5 bg-brand-line', index === 0 ? 'top-1/2' : 'top-0', last ? 'bottom-1/2' : 'bottom-0')} />
            <span className="relative flex items-center">
                {award ? (
                    <span className="inline-flex size-9 items-center justify-center rounded-pill border-2 border-brand bg-surface text-brand">
                        <Award aria-hidden="true" size={18} />
                    </span>
                ) : (
                    <span className="inline-flex size-9 items-center justify-center rounded-pill bg-brand text-body font-semibold text-on-brand tabular-nums">
                        <span className="sr-only">{p.stepLabel(index + 1)}</span>
                        <span aria-hidden="true">{index + 1}</span>
                    </span>
                )}
            </span>
            <div className="min-w-0">{children}</div>
        </li>
    );
}

function CourseRow({ course, done }) {
    const eyebrow = [course.category?.name, LEVEL_LABELS[course.level]].filter(Boolean).join(' · ');
    const meta = [formatMinutes(course.estimatedMinutes), course.enrollmentCount ? p.learners(course.enrollmentCount) : null].filter(Boolean).join(' · ');
    return (
        <div className="flex min-w-0 items-center gap-4 rounded-control-sm border border-line bg-surface py-3 pl-3 pr-3 sm:gap-5 sm:pr-5">
            <Cover src={course.coverUrl} sizes="176px" className="hidden h-[99px] w-[176px] shrink-0 rounded-tag sm:block" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {eyebrow ? <p className="m-0 truncate text-caption text-ink-2">{eyebrow}</p> : null}
                <h3 className="m-0 break-words text-h4 text-ink">{course.title}</h3>
                {meta ? <p className="m-0 text-body-sm text-ink-2">{meta}</p> : null}
                {done ? (
                    <p className="m-0 inline-flex items-center gap-1.5 text-body-sm font-medium text-success-ink">
                        <Check aria-hidden="true" size={14} />
                        {p.completedCourse}
                    </p>
                ) : null}
            </div>
            <Link href={`/courses/${course.id}`} aria-label={p.viewCourseNamed(course.title)} className={cx(BRAND_TEXT_BUTTON, 'px-3')}>
                {p.viewCourse}
            </Link>
        </div>
    );
}

/**
 * Shape of the path certificate (Learner/Certificate in 445:14037), with the
 * real path title and a "ชื่อของคุณ" placeholder instead of a made-up holder.
 */
function CertificatePreview({ title }) {
    return (
        <figure aria-label={p.certPreviewLabel} className="m-0 w-full max-w-[520px] rounded-control-sm border border-line bg-surface p-3 shadow-elev-md">
            <div className="relative flex aspect-[520/343] flex-col items-center justify-center gap-1.5 rounded-tag border border-line-subtle px-6 text-center">
                <img src="/brand/gsu-mark.svg" alt="" width={28} height={28} className="absolute left-5 top-5" />
                <p className="m-0 text-h2 text-ink sm:text-[28px] sm:leading-10">{p.certHeading}</p>
                <p className="m-0 text-caption text-ink-2">{p.certGivenTo}</p>
                <p className="m-0 text-h3 text-brand-strong">{p.certYourName}</p>
                <p className="m-0 text-caption text-ink-2">{p.certCompleted}</p>
                <p className="m-0 line-clamp-2 text-body font-semibold text-ink">{title}</p>
                <QrCode aria-hidden="true" size={32} strokeWidth={1.5} className="absolute bottom-5 right-5 text-ink-icon" />
            </div>
        </figure>
    );
}

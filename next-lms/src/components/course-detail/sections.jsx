// Read-only sections of the course detail page (Figma B1.3 430:12325).
// No hooks here: they render on the server. Interactive parts (enrol card,
// reviews) live in their own client components.

import Link from 'next/link';
import {
    ArrowRight,
    Award,
    BookOpen,
    Check,
    CirclePlay,
    Clock,
    Gauge,
    Languages,
    Layers,
    Lock,
    Minus,
    Plus,
} from 'lucide-react';
import { Avatar, Breadcrumb, CourseCard, Stars, cx } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import { Markdown } from '@/components/ui/RichText';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { duration, lessonNumber } from './format';
import { s } from './strings';

const linkClass = cx(
    'inline-flex items-center gap-1.5 rounded-tag text-body font-medium text-brand-strong',
    colorTransition,
    focusRing,
    'ui-hover:text-ink',
);

/** h2 + optional right-side link, as in every Figma "Section head". */
export function SectionHead({ id, title, children }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 id={id} className="m-0 min-w-0 text-h2 text-ink">{title}</h2>
            {children}
        </div>
    );
}

export function SectionLink({ href, children }) {
    return (
        <Link href={href} className={linkClass}>
            {children}
            <ArrowRight aria-hidden="true" size={16} className="shrink-0" />
        </Link>
    );
}

/** Content block with the divider and 40px rhythm of the left column. */
export function Block({ labelledBy, children, className }) {
    return (
        <section aria-labelledby={labelledBy} className={cx('flex flex-col gap-6 border-b border-line-subtle py-10 last:border-b-0', className)}>
            {children}
        </section>
    );
}

export function DetailBreadcrumb({ course }) {
    const items = [{ label: s.allCourses, href: '/courses' }];
    if (course.category) {
        items.push({ label: course.category.name, href: `/courses?category=${encodeURIComponent(course.category.slug || course.category.id)}` });
    }
    items.push({ label: course.title });
    return <Breadcrumb items={items} includesCurrent />;
}

function Fact({ icon: Icon, children }) {
    return (
        <li className="inline-flex items-center gap-2 text-body font-medium text-ink">
            <Icon aria-hidden="true" size={18} className="shrink-0 text-brand" />
            <span>{children}</span>
        </li>
    );
}

/** Hero: category, title, outcome line, key facts, rating, instructor. */
export function Hero({ course }) {
    const lessons = course.curriculum?.length || 0;
    const time = duration(course.estimatedMinutes);
    const instructor = course.instructors?.[0];
    const hasRating = Number(course.ratingCount) > 0;
    return (
        <header className="flex flex-col gap-5 border-b border-line-subtle pb-9">
            {course.category ? (
                <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">
                    {course.category.name}
                </span>
            ) : null}
            <h1 className="m-0 max-w-[620px] break-words text-[2rem] font-semibold leading-[3rem] text-ink lg:text-[3rem] lg:leading-[4.5rem]">
                {course.title}
            </h1>
            {course.outcomeLine ? <p className="m-0 text-body-lg text-ink-2">{course.outcomeLine}</p> : null}

            <ul className="m-0 flex list-none flex-wrap items-center gap-x-7 gap-y-3 border-y border-line-subtle p-0 py-4">
                {lessons ? <Fact icon={Layers}>{s.lessons(lessons)}</Fact> : null}
                {time ? <Fact icon={Clock}>{time}</Fact> : null}
                {s.level[course.level] ? <Fact icon={Gauge}>{s.level[course.level]}</Fact> : null}
                {s.language[course.language] ? <Fact icon={Languages}>{s.language[course.language]}</Fact> : null}
                {course.hasCertificate ? <Fact icon={Award}>{s.hasCertificate}</Fact> : null}
            </ul>

            {hasRating || course.learnerCount ? (
                <p className="m-0 flex flex-wrap items-center gap-2 text-body">
                    {hasRating ? (
                        <>
                            <Stars value={course.ratingAvg} />
                            <span className="font-semibold text-ink tabular-nums">
                                {Number(course.ratingAvg).toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </span>
                            <Link href={`/courses/${course.id}/reviews`} className={cx('font-medium text-brand-strong underline underline-offset-2 rounded-tag', focusRing, 'ui-hover:text-ink')}>
                                {s.reviewsCount(course.ratingCount)}
                            </Link>
                        </>
                    ) : null}
                    {hasRating && course.learnerCount ? <span aria-hidden="true" className="text-ink-3">·</span> : null}
                    {course.learnerCount ? <span className="text-ink-2 tabular-nums">{s.learners(course.learnerCount)}</span> : null}
                </p>
            ) : null}

            {instructor ? (
                <div className="flex items-center gap-3">
                    <Avatar src={instructor.avatar} name={instructor.name} size="md" />
                    <div className="flex min-w-0 flex-col">
                        <span className="text-caption text-ink-3">{s.instructor}</span>
                        <span className="truncate text-body font-semibold text-ink">{instructor.name}</span>
                    </div>
                </div>
            ) : null}
        </header>
    );
}

/** สิ่งที่จะได้เรียนรู้ — two columns of checks on a subtle panel. */
export function Outcomes({ course }) {
    const items = (Array.isArray(course.learningOutcomes) ? course.learningOutcomes : []).filter((item) => typeof item === 'string' && item.trim());
    if (!items.length && !course.description) return null;
    return (
        <Block labelledBy="cd-outcomes">
            <SectionHead id="cd-outcomes" title={s.outcomesTitle} />
            {course.description ? <Markdown source={course.description} className="text-body-lg text-ink-2" /> : null}
            {items.length ? (
                <ul className="m-0 grid list-none grid-cols-1 gap-x-8 gap-y-4 rounded-control bg-subtle p-6 sm:grid-cols-2">
                    {items.map((item) => (
                        <li key={item} className="flex min-w-0 items-start gap-3 text-body text-ink">
                            <Check aria-hidden="true" size={20} className="mt-px shrink-0 text-brand" />
                            <span className="min-w-0 break-words">{item}</span>
                        </li>
                    ))}
                </ul>
            ) : null}
        </Block>
    );
}

/** เนื้อหาคอร์ส — the lesson list (the API returns lessons without chapters). */
export function Curriculum({ course, unlocked = false }) {
    const lessons = course.curriculum || [];
    if (!lessons.length) return null;
    const total = duration(course.estimatedMinutes);
    return (
        <Block labelledBy="cd-curriculum">
            <SectionHead id="cd-curriculum" title={s.curriculumTitle}>
                <span className="text-body-sm text-ink-2">{[s.lessons(lessons.length), total].filter(Boolean).join(' · ')}</span>
            </SectionHead>
            <ol className="m-0 list-none overflow-hidden rounded-control border border-line p-0">
                {lessons.map((lesson, index) => {
                    const open = unlocked || lesson.isPreview;
                    const Icon = open ? CirclePlay : Lock;
                    const minutes = Number(lesson.durationMinutes) > 0 ? duration(lesson.durationMinutes) : '';
                    return (
                        <li key={lesson.id} className="flex items-center gap-3 border-t border-line-subtle px-4 py-3.5 first:border-t-0 sm:pl-5 sm:pr-5">
                            <Icon aria-hidden="true" size={18} className={cx('shrink-0', open ? 'text-brand' : 'text-ink-3')} />
                            {!open ? <span className="sr-only">{s.lessonLocked}</span> : null}
                            <span className="shrink-0 font-code text-caption font-medium text-ink-3 tabular-nums">{lessonNumber(index)}</span>
                            <span className={cx('min-w-0 flex-1 break-words text-body', open ? 'text-ink' : 'text-ink-2')}>{lesson.title}</span>
                            {lesson.isPreview && !unlocked ? (
                                <span className="shrink-0 rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{s.previewAvailable}</span>
                            ) : null}
                            {minutes ? <span className="shrink-0 font-code text-caption font-medium text-ink-2 tabular-nums">{minutes}</span> : null}
                        </li>
                    );
                })}
            </ol>
        </Block>
    );
}

/** คอร์สนี้อยู่ในเส้นทาง — numbered timeline, this course highlighted. */
export function PathTimeline({ path, courseId }) {
    if (!path || !path.courses?.length) return null;
    const minutes = path.courses.reduce((sum, course) => sum + (Number(course.estimatedMinutes) || 0), 0);
    const steps = path.courses;
    return (
        <Block labelledBy="cd-path">
            <SectionHead id="cd-path" title={s.pathTitle}>
                <SectionLink href={`/paths/${path.id}`}>{s.viewPath}</SectionLink>
            </SectionHead>
            <div className="flex flex-col gap-0.5">
                <p className="m-0 text-h4 text-ink">{path.title}</p>
                <p className="m-0 text-body-sm text-ink-2">{s.pathMeta(steps.length, duration(minutes))}</p>
            </div>
            <ol className="m-0 flex list-none flex-col p-0">
                {steps.map((step, index) => {
                    const current = step.id === Number(courseId);
                    const last = index === steps.length - 1 && !path.hasCertificate;
                    const body = (
                        <>
                            <Cover src={step.coverUrl} sizes="64px" className="h-9 w-16 shrink-0 rounded-tag" />
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-body font-semibold text-ink">{step.title}</span>
                                {duration(step.estimatedMinutes) ? <span className="text-body-sm text-ink-2">{duration(step.estimatedMinutes)}</span> : null}
                            </span>
                            {current ? <span className="shrink-0 rounded-pill bg-brand px-2.5 py-[3px] text-caption font-medium text-on-brand">{s.thisCourse}</span> : null}
                        </>
                    );
                    return (
                        <li key={step.id} className="flex items-stretch gap-3">
                            <TimelineDot index={index} first={index === 0} last={last} active={current} />
                            {current || !step.public ? (
                                <div aria-current={current ? 'step' : undefined} className={cx('my-2 flex min-w-0 flex-1 items-center gap-3.5 rounded-control-sm border p-2', current ? 'border-brand-line bg-brand-soft' : 'border-transparent')}>
                                    {body}
                                </div>
                            ) : (
                                <Link href={`/courses/${step.id}`} className={cx('my-2 flex min-w-0 flex-1 items-center gap-3.5 rounded-control-sm border border-transparent p-2', colorTransition, focusRing, 'ui-hover:bg-hover')}>
                                    {body}
                                </Link>
                            )}
                        </li>
                    );
                })}
                {path.hasCertificate ? (
                    <li className="flex items-stretch gap-3">
                        <TimelineDot icon first={false} last />
                        <div className="my-2 flex min-w-0 flex-1 items-center gap-3.5 p-2">
                            <span aria-hidden="true" className="h-9 w-16 shrink-0 rounded-tag bg-brand-soft" />
                            <span className="flex min-w-0 flex-col">
                                <span className="text-body font-semibold text-ink">{s.pathCertificate}</span>
                                <span className="text-body-sm text-ink-2">{s.verifiableByQr}</span>
                            </span>
                        </div>
                    </li>
                ) : null}
            </ol>
        </Block>
    );
}

function TimelineDot({ index, first, last, active, icon }) {
    return (
        <span aria-hidden="true" className="relative flex w-7 shrink-0 justify-center">
            <span className={cx('absolute left-1/2 w-0.5 -translate-x-1/2 bg-line', first ? 'top-1/2' : 'top-0', last ? 'bottom-1/2' : 'bottom-0')} />
            <span
                className={cx(
                    'relative z-[1] my-auto inline-flex size-7 items-center justify-center rounded-pill border text-body-sm font-medium tabular-nums',
                    active ? 'border-brand bg-brand text-on-brand' : 'border-line-strong bg-surface text-ink-2',
                )}
            >
                {icon ? <Award size={16} className="text-brand" /> : index + 1}
            </span>
        </span>
    );
}

/** ผู้สอน — every instructor the API lists. */
export function Instructors({ course, courseCount }) {
    const people = course.instructors || [];
    if (!people.length) return null;
    return (
        <Block labelledBy="cd-instructor">
            <SectionHead id="cd-instructor" title={s.instructorTitle} />
            {people.map((person, index) => (
                <div key={person.id} className="flex flex-col gap-5">
                    <div className="flex items-center gap-4">
                        <Avatar src={person.avatar} name={person.name} size="xl" />
                        <div className="flex min-w-0 flex-col gap-0.5">
                            <p className="m-0 text-h4 text-ink">{person.name}</p>
                            {person.headline ? <p className="m-0 text-body text-ink-2">{person.headline}</p> : null}
                        </div>
                    </div>
                    {person.bio ? <p className="m-0 max-w-[640px] whitespace-pre-line break-words text-body text-ink">{person.bio}</p> : null}
                    {Array.isArray(person.expertise) && person.expertise.length ? (
                        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                            {person.expertise.map((tag) => (
                                <li key={tag} className="rounded-pill bg-muted px-2.5 py-[3px] text-body-sm text-ink-2">{tag}</li>
                            ))}
                        </ul>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        {index === 0 && Number.isFinite(courseCount) && courseCount > 0 ? (
                            <span className="inline-flex items-center gap-2 text-body font-medium text-ink">
                                <BookOpen aria-hidden="true" size={18} className="text-brand" />
                                {s.instructorCourses(courseCount)}
                            </span>
                        ) : null}
                        <SectionLink href={`/instructors/${person.id}`}>{s.instructorAllCourses}</SectionLink>
                    </div>
                </div>
            ))}
        </Block>
    );
}

/** คำถามที่พบบ่อย — answers built from this course's data. Native <details>. */
export function Faq({ course, rounds }) {
    const lessons = course.curriculum?.length ? s.lessons(course.curriculum.length) : '';
    const time = duration(course.estimatedMinutes);
    const needsApproval = rounds.some((round) => round.approval);
    const prerequisites = course.prerequisites || [];
    const items = [];
    if (course.hasCertificate) items.push({ q: s.faq.certificateQ, a: <p className="m-0">{s.faq.certificateA}</p> });
    items.push({
        q: s.faq.prerequisitesQ,
        a: prerequisites.length ? (
            <div className="flex flex-col gap-2">
                <p className="m-0">{s.faq.prerequisitesSome}</p>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
                    {prerequisites.map((item) => (
                        <li key={item.id}>
                            <Link href={`/courses/${item.id}`} className={cx('text-brand-strong underline underline-offset-2 rounded-tag', focusRing)}>{item.title}</Link>
                        </li>
                    ))}
                </ul>
            </div>
        ) : <p className="m-0">{s.faq.prerequisitesNone}</p>,
    });
    if (lessons) items.push({ q: s.faq.durationQ, a: <p className="m-0">{time ? s.faq.durationA(time, lessons) : s.faq.durationLessonsOnly(lessons)}</p> });
    if (rounds.length) items.push({ q: s.faq.startQ, a: <p className="m-0">{needsApproval ? s.faq.startApproval : s.faq.startAuto}</p> });

    return (
        <Block labelledBy="cd-faq">
            <SectionHead id="cd-faq" title={s.faqTitle} />
            <div className="border-t border-line">
                {items.map((item, index) => (
                    <details key={item.q} open={index === 0} className="group border-b border-line">
                        <summary className={cx('flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-body-lg font-semibold text-ink [&::-webkit-details-marker]:hidden', focusRing)}>
                            <span className="min-w-0">{item.q}</span>
                            <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-pill bg-muted text-ink-icon group-open:bg-brand group-open:text-on-brand">
                                <Plus size={16} className="group-open:hidden" />
                                <Minus size={16} className="hidden group-open:block" />
                            </span>
                        </summary>
                        <div className="pb-5 pr-10 text-body text-ink-2">{item.a}</div>
                    </details>
                ))}
            </div>
        </Block>
    );
}

/** คอร์สที่เกี่ยวข้อง — full-width band of catalogue cards. */
export function Related({ courses }) {
    if (!courses?.length) return null;
    return (
        <section aria-labelledby="cd-related" className="bg-subtle">
            <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-14 sm:px-6 xl:px-0">
                <SectionHead id="cd-related" title={s.relatedTitle}>
                    <SectionLink href="/courses">{s.viewAllCourses}</SectionLink>
                </SectionHead>
                <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-4">
                    {courses.map((course) => (
                        <li key={course.id} className="min-w-0">
                            <CourseCard course={course} />
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

'use client';

import Link from 'next/link';
import { ArrowRight, Award, CalendarClock, Check, CirclePlay, Clock, NotebookPen, Sparkles } from 'lucide-react';
import { ContinueCard, CourseCard, EmptyState, ErrorState, MiniCertificate, StatusPill, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { formatMinutes } from '@/components/ui/format';
import { thaiDate } from '@/components/my-courses/dates';
import { h } from './strings';

export const PANEL = 'rounded-panel border border-line bg-surface';

/** Section title with an optional "see more →" link on the right. */
export function SectionHead({ id, title, href, linkLabel, children }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 items-center gap-2">
                <h2 id={id} className="m-0 text-h3 text-ink">{title}</h2>
                {children}
            </div>
            {href ? (
                <Link href={href} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-control-sm text-body-sm font-medium text-brand-strong sm:min-h-0', colorTransition, focusRing, 'ui-hover:text-ink')}>
                    {linkLabel}
                    <ArrowRight aria-hidden="true" size={16} />
                </Link>
            ) : null}
        </div>
    );
}

/** A section that failed to load: its own red box and retry (the other sections stay). */
function SectionError({ onRetry }) {
    return <ErrorState title={h.sectionError} onRetry={onRetry} retryLabel={h.retry} className="px-0 py-4" />;
}

function CountPill({ children }) {
    return <span className="inline-flex min-w-6 items-center justify-center rounded-pill bg-muted px-2.5 py-[3px] text-caption font-medium text-ink-2 tabular-nums">{children}</span>;
}

/** B2.1 hero: the ContinueCard primitive fed with the real next clip, or an empty state. */
export function ContinueHero({ hero, error = false, onRetry }) {
    if (error) {
        return (
            <section aria-label={h.continueSection} className={cx(PANEL, 'flex min-h-[236px] items-center justify-center p-5')}>
                <SectionError onRetry={onRetry} />
            </section>
        );
    }
    if (!hero) {
        return (
            <section aria-label={h.continueSection} className={cx(PANEL, 'flex min-h-[236px] items-center justify-center')}>
                <EmptyState
                    title={h.noContinue}
                    icon={Clock}
                    action={<Link href="/courses" className={buttonClasses({ variant: 'primary', pill: true })}>{h.browseCourses}</Link>}
                />
            </section>
        );
    }
    const label = hero.clip ? h.clipOf(hero.clip.position, hero.clip.total, hero.clip.title) : null;
    return (
        <ContinueCard
            course={hero.course}
            progress={{ percent: hero.progress }}
            nextLesson={label ? { label } : null}
            remaining={hero.remaining}
            continueHref={hero.continueHref}
            courseHref={hero.courseHref}
            className="h-full"
        />
    );
}

/**
 * "เวลาเรียนสัปดาห์นี้". `weekly` = { totalMinutes, averageMinutes, todayMinutes,
 * days: [{ key, label, minutes, today }] } once an API provides it; until
 * then it is null and the card shows its empty state (no invented numbers).
 */
export function WeeklyCard({ weekly, error = false, onRetry }) {
    const max = weekly ? Math.max(1, ...weekly.days.map((day) => day.minutes || 0)) : 1;
    return (
        <section aria-labelledby="weekly-title" className={cx(PANEL, 'flex min-w-0 flex-col gap-3 p-5 sm:p-6')}>
            <h2 id="weekly-title" className="m-0 text-body-sm font-medium text-ink-2">{h.weeklyTitle}</h2>
            {error ? <SectionError onRetry={onRetry} /> : weekly ? (
                <>
                    <p className="m-0 text-stat text-ink tabular-nums">{formatMinutes(weekly.totalMinutes) || h.minutesShort(0)}</p>
                    <ol aria-label={h.weeklyChart} className="m-0 grid flex-1 list-none grid-cols-7 items-end gap-2 p-0">
                        {weekly.days.map((day) => (
                            <li key={day.key} className="flex h-full min-h-28 flex-col items-center justify-end gap-1.5">
                                <span className="text-caption text-ink-3 tabular-nums">{day.minutes || '–'}</span>
                                <span
                                    aria-hidden="true"
                                    className={cx('w-full max-w-6 rounded-tag', day.today ? 'bg-brand' : 'bg-brand-tint')}
                                    style={{ height: `${Math.max(4, Math.round(((day.minutes || 0) / max) * 80))}px` }}
                                />
                                <span className={cx('text-caption', day.today ? 'font-semibold text-ink' : 'text-ink-3')}>{day.label}</span>
                                <span className="sr-only">{h.dayMinutes(day.label, day.minutes || 0)}</span>
                            </li>
                        ))}
                    </ol>
                    <p className="m-0 text-caption text-ink-2">{h.weeklyFooter(formatMinutes(weekly.averageMinutes) || h.minutesShort(0), formatMinutes(weekly.todayMinutes) || h.minutesShort(0))}</p>
                </>
            ) : (
                <EmptyState title={h.weeklyEmpty} icon={Clock} className="flex-1 py-6" />
            )}
        </section>
    );
}

const STEP_PILL = {
    done: { tone: 'success', text: () => h.stepDone },
    current: { tone: 'info', icon: CirclePlay, text: (step) => h.stepLearning(step.progress) },
    pending: { tone: 'warning', text: () => h.stepPending },
    next: { tone: 'neutral', text: () => h.stepNext },
};

function StepNode({ status, index, certificate }) {
    const base = 'relative z-[1] inline-flex size-7 shrink-0 items-center justify-center rounded-pill text-body-sm font-semibold';
    if (certificate) return <span aria-hidden="true" className={cx(base, status === 'done' ? 'bg-success text-on-brand' : 'border border-line-input bg-surface text-ink-2')}><Award size={16} /></span>;
    if (status === 'done') return <span aria-hidden="true" className={cx(base, 'bg-brand text-on-brand')}><Check size={16} strokeWidth={2.5} /></span>;
    if (status === 'current' || status === 'pending') return <span aria-hidden="true" className={cx(base, 'border-2 border-brand bg-surface text-brand-strong')}>{index + 1}</span>;
    return <span aria-hidden="true" className={cx(base, 'border border-line-input bg-surface text-ink-2')}>{index + 1}</span>;
}

/** "เส้นทางของฉัน": path header + a course timeline ending with the path certificate. */
export function PathPanel({ path, error = false, onRetry }) {
    if (error) {
        return (
            <section aria-labelledby="path-title" className={cx(PANEL, 'flex flex-col gap-2 p-5 sm:p-6')}>
                <h2 id="path-title" className="m-0 text-h4 text-ink">{h.pathTitle}</h2>
                <SectionError onRetry={onRetry} />
            </section>
        );
    }
    if (!path) {
        return (
            <section aria-labelledby="path-title" className={cx(PANEL, 'flex flex-col gap-2 p-5 sm:p-6')}>
                <h2 id="path-title" className="m-0 text-h4 text-ink">{h.pathTitle}</h2>
                <EmptyState
                    title={h.pathEmpty}
                    icon={CalendarClock}
                    className="py-6"
                    action={<Link href="/paths" className={buttonClasses({ variant: 'secondary', pill: true })}>{h.pathChoose}</Link>}
                />
            </section>
        );
    }
    const items = [
        ...path.steps.map((step, index) => ({ ...step, index, certificate: false })),
        ...(path.hasCertificate ? [{ id: 'certificate', certificate: true, status: path.certificateIssued ? 'done' : 'next', title: path.title }] : []),
    ];
    return (
        <section aria-labelledby="path-title" className={cx(PANEL, 'flex flex-col gap-6 p-5 sm:p-6')}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 id="path-title" className="m-0 text-h4 text-ink">{h.pathTitle}</h2>
                <Link href={path.href} className={cx('inline-flex max-w-full items-center rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong', colorTransition, focusRing, 'ui-hover:bg-brand-tint')}>
                    <span className="truncate">{path.title}</span>
                </Link>
                <span className="hidden flex-1 sm:block" />
                <p className="m-0 w-full text-body-sm text-ink-2 tabular-nums sm:w-auto">{h.pathDone(path.done, path.total)}</p>
                {path.next ? (
                    <Link href={path.next.href} className={buttonClasses({ variant: 'primary', pill: true })}>
                        <ArrowRight aria-hidden="true" size={16} />
                        {h.pathContinue}
                    </Link>
                ) : (
                    <Link href={path.href} className={buttonClasses({ variant: 'secondary', pill: true })}>{h.pathView}</Link>
                )}
            </div>
            <ol aria-label={h.stepsLabel} className="m-0 flex list-none flex-col p-0 md:grid md:gap-4" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
                {items.map((item, i) => {
                    const last = i === items.length - 1;
                    const lineDone = item.status === 'done' && !item.certificate;
                    const pill = item.certificate
                        ? { tone: item.status === 'done' ? 'success' : 'neutral', text: item.status === 'done' ? h.stepCertificateDone : h.stepCertificateOpen }
                        : { tone: STEP_PILL[item.status].tone, icon: STEP_PILL[item.status].icon, text: STEP_PILL[item.status].text(item) };
                    const title = item.certificate ? h.stepCertificate : item.title;
                    return (
                        <li key={item.id} aria-current={item.status === 'current' ? 'step' : undefined} className="relative flex gap-3 pb-5 md:flex-col md:gap-3 md:pb-0">
                            <div className="flex flex-col items-center md:flex-row">
                                <StepNode status={item.status} index={item.index} certificate={item.certificate} />
                                {!last ? (
                                    <span aria-hidden="true" className={cx('w-0.5 flex-1 md:h-0.5 md:w-auto', lineDone ? 'bg-brand' : 'bg-line')} />
                                ) : null}
                            </div>
                            <div className="flex min-w-0 flex-col items-start gap-1.5 md:pr-2">
                                {item.certificate || item.status === 'done' ? (
                                    <span className={cx('line-clamp-2 text-body-sm font-semibold', item.status === 'next' ? 'text-ink-2' : 'text-ink')}>{title}</span>
                                ) : (
                                    <Link href={item.href} className={cx('line-clamp-2 rounded-tag text-body-sm font-semibold text-ink', colorTransition, focusRing, 'ui-hover:text-brand-strong')}>{title}</Link>
                                )}
                                {item.certificate ? (
                                    <span className="line-clamp-1 text-caption text-ink-3">{path.title}</span>
                                ) : item.minutes ? (
                                    <span className="text-caption text-ink-3 tabular-nums">{formatMinutes(item.minutes)}</span>
                                ) : null}
                                <StatusPill tone={pill.tone} icon={pill.icon}>{pill.text}</StatusPill>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

/** "กำลังเรียน": up to four enrolled course cards. */
export function LearningCards({ cards }) {
    return (
        <section aria-labelledby="learning-title" className="flex flex-col gap-4">
            <SectionHead id="learning-title" title={h.learningTitle} href="/my-courses" linkLabel={h.toMyCourses} />
            {cards.length ? (
                <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
                    {cards.map((card) => (
                        <li key={card.id} className="min-w-0">
                            <CourseCard course={card} href={card.href} status="enrolled" progress={card.progress} />
                        </li>
                    ))}
                </ul>
            ) : (
                <div className={PANEL}>
                    <EmptyState title={h.learningEmpty} action={<Link href="/courses" className={buttonClasses({ variant: 'primary', pill: true })}>{h.browseCourses}</Link>} />
                </div>
            )}
        </section>
    );
}

function taskTone(daysLeft) {
    if (daysLeft === null) return { box: 'bg-warn-soft text-warn-icon', pill: 'warning' };
    if (daysLeft <= 7) return { box: 'bg-danger-soft text-danger', pill: 'danger' };
    if (daysLeft <= 14) return { box: 'bg-warn-soft text-warn-icon', pill: 'warning' };
    return { box: 'bg-muted text-ink-3', pill: 'neutral' };
}

/** "ต้องทำให้เสร็จ": rounds ending soon and questionnaires before a certificate. */
export function TasksPanel({ tasks, error = false, onRetry }) {
    return (
        <section aria-labelledby="tasks-title" className={cx(PANEL, 'flex min-w-0 flex-col gap-2 p-5 sm:p-6')}>
            <div className="flex items-center gap-2">
                <h2 id="tasks-title" className="m-0 text-h3 text-ink">{h.tasksTitle}</h2>
                {!error && tasks?.total ? <CountPill><span className="sr-only">{h.tasksCount(tasks.total)}</span><span aria-hidden="true">{tasks.total}</span></CountPill> : null}
            </div>
            {error ? <SectionError onRetry={onRetry} /> : tasks.items.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                    {tasks.items.map((task) => {
                        const tone = taskTone(task.daysLeft);
                        const Icon = task.kind === 'questionnaire' ? NotebookPen : CalendarClock;
                        return (
                            <li key={task.key} className="border-t border-line-subtle first:border-t-0">
                                <Link href={task.href} className={cx('-mx-2 flex items-center gap-3 rounded-control px-2 py-3.5 sm:gap-4', colorTransition, focusRing, 'ui-hover:bg-hover')}>
                                    <span aria-hidden="true" className={cx('inline-flex size-10 shrink-0 items-center justify-center rounded-control-sm', tone.box)}>
                                        <Icon size={18} />
                                    </span>
                                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="text-body font-medium text-ink">{task.kind === 'questionnaire' ? h.taskQuestionnaire : h.taskRoundEnds(thaiDate(task.date))}</span>
                                        <span className="truncate text-body-sm text-ink-3">{h.taskLine(task.course, task.round)}</span>
                                    </span>
                                    <StatusPill tone={tone.pill} icon={task.daysLeft === null ? Award : CalendarClock}>
                                        {task.daysLeft === null ? h.beforeCertificate : h.daysLeft(task.daysLeft)}
                                    </StatusPill>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <EmptyState title={h.tasksEmpty} className="flex-1" />
            )}
        </section>
    );
}

/** "ใบประกาศล่าสุด": two newest certificates; each opens the holder view (view / download / verify). */
export function CertificatesPanel({ certificates, recipientName, error, onRetry }) {
    let body;
    if (error) body = <SectionError onRetry={onRetry} />;
    else if (!certificates.length) body = <EmptyState title={h.certificatesEmpty} icon={Award} className="flex-1" />;
    else {
        body = (
            <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0">
                {certificates.map((cert) => {
                    const title = cert.title || h.pathCertificate;
                    return (
                        <li key={cert.code} className="min-w-0">
                            <Link href={`/certificates/${encodeURIComponent(cert.code)}`} aria-label={h.viewCertificate(title)} className={cx('group flex flex-col gap-2 rounded-control-sm', focusRing)}>
                                <span className={cx('block overflow-hidden rounded-control-sm border border-line', colorTransition, 'group-hover:border-brand-line')}>
                                    <MiniCertificate compact certificate={{ title, issuedAt: cert.issuedAt, recipientName }} />
                                </span>
                                <span className="line-clamp-2 text-body-sm font-medium text-ink group-hover:text-brand-strong">{title}</span>
                                <span className="text-caption text-ink-2 tabular-nums">{thaiDate(cert.issuedAt)}</span>
                                <span className="truncate font-code text-caption text-ink-3">{cert.code}</span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        );
    }
    return (
        <section aria-labelledby="certs-title" className={cx(PANEL, 'flex min-w-0 flex-col gap-4 p-5 sm:p-6')}>
            <SectionHead id="certs-title" title={h.certificatesTitle} href="/certificates" linkLabel={h.seeAll} />
            {body}
        </section>
    );
}

function reasonText(reason) {
    if (reason.kind === 'completed') return h.reasonCompleted(reason.title);
    if (reason.kind === 'learning') return h.reasonLearning(reason.title);
    if (reason.kind === 'path') return h.reasonPath(reason.title);
    return h.reasonPopular;
}

/** "แนะนำสำหรับคุณ": catalogue cards, each with the real reason it was picked. */
export function Recommendations({ items, error = false, onRetry }) {
    return (
        <section aria-labelledby="recommend-title" className="flex flex-col gap-4">
            <SectionHead id="recommend-title" title={h.recommendTitle} href="/courses" linkLabel={h.seeAllCourses} />
            {error ? (
                <div className={PANEL}>
                    <SectionError onRetry={onRetry} />
                </div>
            ) : items.length ? (
                <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
                    {items.map(({ course, reason }) => (
                        <li key={course.id} className="flex min-w-0 flex-col gap-2">
                            <p className="m-0 flex min-w-0 items-center gap-1.5 text-caption font-medium text-brand-strong">
                                <Sparkles aria-hidden="true" size={14} className="shrink-0" />
                                <span className="truncate">{reasonText(reason)}</span>
                            </p>
                            <CourseCard course={course} className="flex-1" />
                        </li>
                    ))}
                </ul>
            ) : (
                <div className={PANEL}>
                    <EmptyState title={h.recommendEmpty} />
                </div>
            )}
        </section>
    );
}

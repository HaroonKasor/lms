'use client';

import Link from 'next/link';
import { CirclePlay, Star } from 'lucide-react';
import { buttonClasses } from './Button';
import Cover from './Cover';
import { ProgressBar } from './Progress';
import { cx, colorTransition, focusRing } from './cx';
import { LEVEL_LABELS, formatMinutes, formatNumber } from './format';
import { t } from './strings';

/**
 * Course card (Figma "Learner/CourseCard v3", catalogue 472:14456 and
 * dashboard 470:13998): cover 159px with a dark "clips · duration" chip,
 * "category · level" in blue caption, 18px title clamped to 2 lines, then
 * either rating + learners (not enrolled) or a progress block (enrolled /
 * completed). The whole card is one link; nothing inside is interactive.
 *
 * `course` follows GET /api/catalog/courses items:
 *   { id, title, category: { name }, level, format, free, coverUrl,
 *     estimatedMinutes, enrollmentCount }
 * Extra, optional fields (not in the catalogue API yet): lessonCount,
 * rating, ratingCount. Learner state comes from `status` + `progress`.
 *
 * status: null | 'enrolled' | 'pending' | 'completed'
 * progress: { percent, done?, total? }
 */

function courseMeta(course) {
    const parts = [];
    if (course.lessonCount) parts.push(t.lessons(course.lessonCount));
    const duration = formatMinutes(course.estimatedMinutes);
    if (duration) parts.push(duration);
    return parts.join(' · ');
}

function eyebrow(course) {
    return [course.category?.name, LEVEL_LABELS[course.level]].filter(Boolean).join(' · ');
}

export function CourseCard({ course, href, status = null, progress, priority = false, className }) {
    const link = href || `/courses/${course.id}`;
    const meta = courseMeta(course);
    const pct = Math.round(progress?.percent ?? 0);
    const completed = status === 'completed';
    const enrolled = status === 'enrolled';

    let coverBadge = null;
    if (completed) coverBadge = <span className="bg-success text-on-brand">{t.statusCompleted}</span>;
    else if (status === 'pending') coverBadge = <span className="bg-warn-soft text-warn-ink">{t.statusPending}</span>;
    else if (!status && course.free) coverBadge = <span className="bg-surface text-brand-strong">{t.free}</span>;

    return (
        <Link
            href={link}
            className={cx(
                'group flex h-full min-w-0 flex-col overflow-hidden rounded-control-sm border border-line bg-surface text-left',
                colorTransition,
                focusRing,
                'ui-hover:border-line-strong',
                className,
            )}
        >
            <Cover src={course.coverUrl} priority={priority} className="h-[159px] w-full shrink-0">
                {coverBadge ? (
                    <span className="absolute left-3 top-3 [&>span]:inline-flex [&>span]:rounded-pill [&>span]:px-2.5 [&>span]:py-1 [&>span]:text-caption [&>span]:font-medium">
                        {coverBadge}
                    </span>
                ) : null}
                {meta ? (
                    <span className="absolute bottom-3 left-3 inline-flex rounded-pill bg-inverse px-2 py-[3px] text-caption font-medium text-on-inverse">
                        {meta}
                    </span>
                ) : null}
            </Cover>

            <div className="flex flex-1 flex-col gap-2 px-4 pb-4 pt-3.5">
                {eyebrow(course) ? <span className="truncate text-caption font-medium text-brand-strong">{eyebrow(course)}</span> : null}
                <h3 className="m-0 line-clamp-2 min-h-14 text-h4 text-ink group-hover:text-brand-strong">{course.title}</h3>

                <div className="mt-auto">
                    {enrolled || completed ? (
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className={cx('text-body-sm font-medium', completed ? 'text-success-ink' : 'text-brand-strong')}>
                                    {completed ? t.statusCompleted : t.learnedPercent(pct)}
                                </span>
                                {!completed && progress?.total ? (
                                    <span className="text-caption text-ink-2 tabular-nums">{t.lessonOf(progress.done ?? 0, progress.total)}</span>
                                ) : null}
                            </div>
                            <ProgressBar value={completed ? 100 : pct} tone={completed ? 'success' : 'brand'} label={t.progress} />
                        </div>
                    ) : (
                        <RatingLine rating={course.rating} count={course.ratingCount} learners={course.enrollmentCount} />
                    )}
                </div>
            </div>
        </Link>
    );
}

function RatingLine({ rating, count, learners }) {
    const hasRating = typeof rating === 'number' && rating > 0;
    if (!hasRating && !learners) return null;
    return (
        <p className="m-0 flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
            {hasRating ? (
                <>
                    <Star aria-hidden="true" size={14} strokeWidth={0} className="fill-warn" />
                    <span className="sr-only">{t.ratingOutOf(rating.toLocaleString('th-TH', { maximumFractionDigits: 1 }))}</span>
                    <span aria-hidden="true" className="text-body-sm font-medium text-ink tabular-nums">
                        {rating.toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </span>
                    {count ? <span className="tabular-nums">({formatNumber(count)})</span> : null}
                </>
            ) : null}
            {hasRating && learners ? <span aria-hidden="true">·</span> : null}
            {learners ? <span className="text-ink-2 tabular-nums">{t.learners(formatNumber(learners))}</span> : null}
        </p>
    );
}

/**
 * Dashboard hero "continue learning" (B2.1): cover on the left, then the
 * next lesson, progress and two actions. It has two separate actions, so it
 * is a card with links, not a single link. Stacks under 640px.
 *
 * nextLesson: { label } e.g. "คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน"
 * remaining: { lessons, minutes }
 */
export function ContinueCard({ course, progress, nextLesson, remaining, continueHref, courseHref, className }) {
    const pct = Math.round(progress?.percent ?? 0);
    const left = [
        remaining?.lessons ? t.lessonsLeft(remaining.lessons) : null,
        remaining?.minutes ? t.aboutMinutes(formatMinutes(remaining.minutes)) : null,
    ]
        .filter(Boolean)
        .join(' · ');
    return (
        <article className={cx('flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface sm:flex-row', className)}>
            <Cover src={course.coverUrl} sizes="(max-width: 640px) 100vw, 320px" priority className="aspect-video w-full shrink-0 sm:aspect-auto sm:min-h-[236px] sm:w-2/5" />
            <div className="flex min-w-0 flex-1 flex-col gap-3 p-5 sm:p-6">
                <span className="inline-flex items-center gap-1.5 text-caption font-medium text-brand-strong">
                    <CirclePlay aria-hidden="true" size={14} />
                    {t.continueEyebrow}
                </span>
                <h2 className="m-0 text-h3 text-ink">{course.title}</h2>
                {nextLesson?.label ? <p className="m-0 text-body text-ink-2">{nextLesson.label}</p> : null}
                <div className="flex items-center gap-3">
                    <ProgressBar value={pct} label={t.progress} className="flex-1" />
                    <span className="shrink-0 text-caption font-semibold text-ink tabular-nums">{t.percent(pct)}</span>
                </div>
                {left ? <p className="m-0 text-caption text-ink-2">{left}</p> : null}
                <div className="mt-auto flex flex-wrap items-center gap-4 pt-1">
                    <Link href={continueHref || `/courses/${course.id}/learn`} className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                        {t.continueAction}
                    </Link>
                    <Link href={courseHref || `/courses/${course.id}`} className={buttonClasses({ variant: 'link' })}>
                        {t.viewCourse}
                    </Link>
                </div>
            </div>
        </article>
    );
}

export default CourseCard;

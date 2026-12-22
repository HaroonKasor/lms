'use client';

import Link from 'next/link';
import { Award } from 'lucide-react';
import { cx, colorTransition, focusRing } from './cx';
import { LEVEL_LABELS, formatMinutes } from './format';
import { t } from './strings';

/**
 * Learning-path card (Figma paths 444:13721): category tag, title, one-line
 * audience, "N คอร์ส · duration · level", a track of one dot per course
 * ending in an award icon, and a full-width "ดูเส้นทาง" pill. The whole card
 * is one link; the pill is only its visual cue.
 *
 * path: { id, title, summary?, category?: { name }, courseCount,
 *         estimatedMinutes?, level?, completedCount? }
 */
export default function PathCard({ path, href, className }) {
    const total = Math.max(1, Number(path.courseCount) || 1);
    const done = Math.max(0, Math.min(total, Number(path.completedCount) || 0));
    const started = typeof path.completedCount === 'number';
    // No count from the caller → leave "N คอร์ส" out rather than print "undefined คอร์ส".
    const hasCount = Number.isFinite(Number(path.courseCount)) && path.courseCount !== null && path.courseCount !== '';
    const meta = [hasCount ? t.coursesCount(path.courseCount) : null, formatMinutes(path.estimatedMinutes), LEVEL_LABELS[path.level]].filter(Boolean).join(' · ');

    return (
        <Link
            href={href || `/paths/${path.id}`}
            className={cx(
                'group flex h-full min-w-0 flex-col gap-3 rounded-control-sm border border-line bg-surface p-5',
                colorTransition,
                focusRing,
                'ui-hover:border-line-strong',
                className,
            )}
        >
            {path.category?.name ? (
                <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2 py-0.5 text-caption font-medium text-brand-strong">{path.category.name}</span>
            ) : null}
            <h3 className="m-0 text-h4 text-ink group-hover:text-brand-strong">{path.title}</h3>
            {path.summary ? <p className="m-0 line-clamp-1 text-body-sm text-ink-2">{path.summary}</p> : null}
            <p className="m-0 text-body-sm font-medium text-ink">{meta}</p>

            <div className="flex items-center py-2" aria-hidden={started ? undefined : true}>
                {started ? <span className="sr-only">{t.pathProgress(done, total)}</span> : null}
                {Array.from({ length: total }, (_, i) => (
                    <span key={i} className="flex flex-1 items-center">
                        <span
                            aria-hidden="true"
                            className={cx(
                                'size-3 shrink-0 rounded-pill',
                                !started || i < done ? 'bg-brand' : 'border-2 border-brand-line bg-surface',
                            )}
                        />
                        <span aria-hidden="true" className={cx('h-0.5 flex-1', !started || i < done ? 'bg-brand-line' : 'bg-line')} />
                    </span>
                ))}
                <Award aria-hidden="true" size={18} className={cx('shrink-0', started && done < total ? 'text-ink-disabled' : 'text-brand')} />
            </div>

            <span className="mt-auto inline-flex h-10 w-full items-center justify-center rounded-pill border border-line text-body font-medium text-ink transition-colors duration-150 group-hover:bg-hover motion-reduce:transition-none">
                {t.viewPath}
            </span>
        </Link>
    );
}

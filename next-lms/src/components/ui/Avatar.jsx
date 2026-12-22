'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx, colorTransition, focusRing, touchTarget } from './cx';
import { t } from './strings';

// Thai vowels written before the consonant they follow in speech.
const LEADING_VOWELS = /^[เแโใไ]+/;

/** "ประภาส เกียรติกุล" → "ปก", "Somchai Jaidee" → "SJ". */
export function initialsOf(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    const first = (word) => Array.from(word.replace(LEADING_VOWELS, '') || word)[0] || '';
    if (parts.length === 0) return '';
    if (parts.length === 1) return first(parts[0]).toUpperCase();
    return (first(parts[0]) + first(parts[parts.length - 1])).toUpperCase();
}

const SIZES = {
    sm: 'size-8 text-caption',
    md: 'size-9 text-body-sm',
    lg: 'size-12 text-body',
    // 40px: the account menu header (Figma Learner/AccountMenu).
    ml: 'size-10 text-body-sm',
    xl: 'size-16 text-h4',
    // 72px: the profile avatar (Figma B9.1 231:6516).
    '2xl': 'size-[72px] text-h4',
};

/**
 * Round avatar (Figma reviews 410:11826): photo when it loads, otherwise
 * initials on blue/50. Decorative by default because the name is usually
 * printed beside it; pass `labelled` to announce the name.
 */
export function Avatar({ src, name, size = 'md', labelled = false, className }) {
    const [failed, setFailed] = useState(false);
    const showImage = src && !failed;
    return (
        <span
            role={labelled ? 'img' : undefined}
            aria-label={labelled ? name : undefined}
            aria-hidden={labelled ? undefined : true}
            className={cx(
                'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-pill bg-brand-soft font-medium text-brand-strong',
                SIZES[size] || SIZES.md,
                className,
            )}
        >
            {showImage ? (
                <img
                    ref={(img) => {
                        // A server-rendered <img> can fail before React attaches onError.
                        if (img && img.complete && img.naturalWidth === 0) setFailed(true);
                    }}
                    src={src}
                    alt=""
                    className="size-full object-cover"
                    onError={() => setFailed(true)}
                />
            ) : (
                initialsOf(name)
            )}
        </span>
    );
}

/**
 * Breadcrumb above a page title (ui-design-rules §1: "‹ ชื่อหน้าแม่", not a
 * back button in the corner). One item renders the back-link form; more
 * items render a trail where the current page is plain text.
 *
 * items: [{ label, href }] — the last item is the current page when
 * `includesCurrent` is true.
 *
 * Figma: back link = chevron-left 16 + medium secondary text, 13px in
 * admin (534:62307) and 14px on learner pages (`size="md"`, 209:4106).
 * Trail (460:14234) = brand-700 links, chevron-right 14 in ink-3, the
 * current page in secondary text.
 */
export function Breadcrumb({ items = [], includesCurrent = false, size = 'sm', className }) {
    if (items.length === 0) return null;
    const textSize = size === 'md' ? 'text-body' : 'text-body-sm';

    if (items.length === 1 && !includesCurrent) {
        const [parent] = items;
        const backClass = cx(
            'relative inline-flex min-w-0 items-center gap-1 rounded-tag font-medium text-ink-2',
            textSize,
            colorTransition,
            focusRing,
            touchTarget,
            'ui-hover:text-brand-strong',
        );
        return (
            <nav aria-label={t.breadcrumb} className={className}>
                <Link href={parent.href} className={backClass}>
                    <ChevronLeft aria-hidden="true" size={16} className="shrink-0" />
                    <span className="truncate">{parent.label}</span>
                </Link>
            </nav>
        );
    }

    return (
        <nav aria-label={t.breadcrumb} className={className}>
            <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
                {items.map((item, i) => {
                    const isCurrent = includesCurrent && i === items.length - 1;
                    return (
                        <li key={`${item.href || ''}-${item.label}`} className="inline-flex min-w-0 items-center gap-2">
                            {i > 0 ? <ChevronRight aria-hidden="true" size={14} className="shrink-0 text-ink-3" /> : null}
                            {isCurrent || !item.href ? (
                                <span aria-current={isCurrent ? 'page' : undefined} className={cx('truncate text-ink-2', textSize)}>
                                    {item.label}
                                </span>
                            ) : (
                                <Link
                                    href={item.href}
                                    className={cx(
                                        'relative inline-flex min-w-0 items-center rounded-tag text-brand-strong underline-offset-4',
                                        textSize,
                                        colorTransition,
                                        focusRing,
                                        touchTarget,
                                        'ui-hover:underline',
                                    )}
                                >
                                    <span className="truncate">{item.label}</span>
                                </Link>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

export default Avatar;

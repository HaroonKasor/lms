'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';
import Select from './Select';
import { cx, colorTransition, focusRing, touchTarget } from './cx';
import { t } from './strings';

/**
 * Table footer pager. Figma: Admin v2/Pagination (527:19625) — range text,
 * 32px square pages (radius 8), current page blue/50 + blue/300 border.
 * Under 640px it collapses to "หน้า X จาก Y" with previous / next.
 *
 * Pages are 1-based. `total` and `pageSize` drive the range and page count.
 */

/** Page list with gaps, e.g. 1 … 4 5 6 … 20. */
export function pageItems(page, count) {
    if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
    const items = [1];
    const start = Math.max(2, Math.min(page - 1, count - 4));
    const end = Math.min(count - 1, Math.max(page + 1, 5));
    if (start > 2) items.push('gap-start');
    for (let p = start; p <= end; p += 1) items.push(p);
    if (end < count - 1) items.push('gap-end');
    items.push(count);
    return items;
}

export default function Pagination({
    page,
    pageSize,
    total,
    onPageChange,
    pageSizeOptions,
    onPageSizeChange,
    unit = t.rangeUnit,
    className,
}) {
    const count = Math.max(1, Math.ceil(total / pageSize));
    const current = Math.min(Math.max(1, page), count);
    const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
    const to = Math.min(current * pageSize, total);
    const go = (p) => {
        const next = Math.min(Math.max(1, p), count);
        if (next !== current) onPageChange?.(next);
    };

    return (
        <nav
            aria-label={t.pagination}
            className={cx('flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3', className)}
        >
            <p className="m-0 hidden text-body-sm text-ink-2 sm:block">{t.range(from, to, total, unit)}</p>

            <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none sm:justify-end">
                {pageSizeOptions && onPageSizeChange ? (
                    <div className="hidden w-38 sm:block">
                        <Select
                            aria-label={t.pageSize}
                            options={pageSizeOptions.map((n) => ({ value: String(n), label: t.pageSizeOption(n) }))}
                            value={String(pageSize)}
                            onChange={(value) => onPageSizeChange(Number(value))}
                        />
                    </div>
                ) : null}

                <Button
                    variant="secondary"
                    size="sm"
                    icon={ChevronLeft}
                    aria-label={t.previousPage}
                    disabled={current <= 1}
                    onClick={() => go(current - 1)}
                    className="order-1 sm:order-none"
                />

                <p className="order-2 m-0 text-body-sm text-ink-2 sm:hidden" aria-live="polite">
                    {t.pageOf(current, count)}
                </p>

                <ol className="m-0 hidden list-none items-center gap-1 p-0 sm:flex">
                    {pageItems(current, count).map((item) =>
                        typeof item === 'number' ? (
                            <li key={item}>
                                <button
                                    type="button"
                                    aria-label={t.goToPage(item)}
                                    aria-current={item === current ? 'page' : undefined}
                                    onClick={() => go(item)}
                                    className={cx(
                                        'relative inline-flex size-8 cursor-pointer items-center justify-center rounded-control-sm border text-body-sm tabular-nums',
                                        colorTransition,
                                        focusRing,
                                        touchTarget,
                                        item === current
                                            ? 'border-brand-line bg-brand-soft font-medium text-brand-strong'
                                            : 'border-transparent text-ink-2 ui-hover:bg-hover ui-hover:text-ink',
                                    )}
                                >
                                    {item}
                                </button>
                            </li>
                        ) : (
                            <li key={item} aria-hidden="true" className="inline-flex size-8 items-center justify-center text-body-sm text-ink-3">
                                …
                            </li>
                        ),
                    )}
                </ol>

                <Button
                    variant="secondary"
                    size="sm"
                    icon={ChevronRight}
                    aria-label={t.nextPage}
                    disabled={current >= count}
                    onClick={() => go(current + 1)}
                    className="order-3 sm:order-none"
                />
            </div>
        </nav>
    );
}

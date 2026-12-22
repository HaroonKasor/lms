'use client';

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx, pageItems } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { c } from './strings';

/**
 * Catalogue pager (Figma 472:14773): centred 40px squares, radius 6,
 * current page blue/600. Real links (`hrefFor(page)`), so a page opens in a new
 * tab and works without JS; a plain click goes through `onNavigate` instead.
 * Under 640px: previous · "หน้า X จาก Y" · next.
 */
export default function CatalogPager({ page, pageCount, hrefFor, onNavigate }) {
    if (pageCount <= 1) return null;
    const box = 'relative inline-flex size-10 shrink-0 items-center justify-center rounded-tag border text-body font-medium tabular-nums';

    const go = (event, target) => {
        if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onNavigate(target);
    };

    const step = (target, label, Icon) =>
        target < 1 || target > pageCount ? (
            <span aria-disabled="true" className={cx(box, 'cursor-not-allowed border-line text-ink-disabled')}>
                <Icon aria-hidden="true" size={18} />
                <span className="sr-only">{label}</span>
            </span>
        ) : (
            <Link
                href={hrefFor(target)}
                onClick={(event) => go(event, target)}
                aria-label={label}
                className={cx(box, 'border-line-input bg-surface text-ink', colorTransition, focusRing, 'ui-hover:bg-hover')}
            >
                <Icon aria-hidden="true" size={18} />
            </Link>
        );

    return (
        <nav aria-label={c.pagination} className="flex items-center justify-center gap-2">
            {step(page - 1, c.previousPage, ChevronLeft)}
            <p className="m-0 px-2 text-body text-ink-2 sm:hidden">{c.pageOf(page, pageCount)}</p>
            <ol className="m-0 hidden list-none items-center gap-2 p-0 sm:flex">
                {pageItems(page, pageCount).map((item) =>
                    typeof item === 'number' ? (
                        <li key={item}>
                            <Link
                                href={hrefFor(item)}
                                onClick={(event) => go(event, item)}
                                aria-label={c.goToPage(item)}
                                aria-current={item === page ? 'page' : undefined}
                                className={cx(
                                    box,
                                    colorTransition,
                                    focusRing,
                                    item === page ? 'border-brand bg-brand text-on-brand' : 'border-line-input bg-surface text-ink ui-hover:bg-hover',
                                )}
                            >
                                {item}
                            </Link>
                        </li>
                    ) : (
                        <li key={item} aria-hidden="true" className="inline-flex size-10 items-center justify-center text-body text-ink-3">
                            …
                        </li>
                    ),
                )}
            </ol>
            {step(page + 1, c.nextPage, ChevronRight)}
        </nav>
    );
}

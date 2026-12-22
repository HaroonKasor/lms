'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { SkipLink } from './parts';
import { s } from './strings';

/**
 * E-book reader (Figma 353:34676): top bar with "← ชั้นหนังสือ", the book
 * title in the middle and a `toolbar` slot on the right (contents, zoom,
 * bookmark, full screen); a grey page area; an optional `footer` slot for the
 * page picker and reading progress.
 */
export default function ReaderShell({ backHref = '/books', backLabel = s.bookshelf, title, toolbar, footer, children }) {
    return (
        <div className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] flex-col bg-canvas font-brand text-ink">
            <SkipLink />
            <header className="sticky top-0 z-30 grid h-14 shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-line bg-surface px-3 sm:px-6">
                <Link
                    href={backHref}
                    className={cx('inline-flex min-h-11 items-center gap-2 rounded-control-sm px-2 text-body font-medium text-ink', colorTransition, focusRing, 'ui-hover:bg-hover')}
                >
                    <ArrowLeft aria-hidden="true" size={20} className="shrink-0" />
                    <span className="hidden sm:inline">{backLabel}</span>
                    <span className="sr-only sm:hidden">{backLabel}</span>
                </Link>
                <h1 className="m-0 truncate text-center text-body font-semibold text-ink">{title}</h1>
                <div role="toolbar" aria-label={title} className="flex items-center justify-end gap-1">
                    {toolbar}
                </div>
            </header>
            <main id="main" tabIndex={-1} className="flex flex-1 justify-center overflow-x-hidden px-3 py-4 outline-none sm:px-6 sm:py-6">
                {children}
            </main>
            {footer ? <footer className="sticky bottom-[var(--cookie-bar-space,0px)] z-30 border-t border-line bg-surface px-3 py-3 sm:px-6">{footer}</footer> : null}
        </div>
    );
}

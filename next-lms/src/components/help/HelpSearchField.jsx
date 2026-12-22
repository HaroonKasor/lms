'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { MAX_QUERY, MIN_QUERY, SEARCH_DELAY_MS, searchUrl } from './searchConfig';
import { helpStrings as s } from './strings';

/**
 * Learner/SearchField for the help centre (pill, search icon, clear button).
 * live: typing updates /help?q= after a pause (the server renders the
 * results, so a shared link shows the same page). submit: Enter goes to
 * /help?q= (category page). Queries under 2 characters are not sent.
 */
export default function HelpSearchField({ initialQuery = '', live = false, size = 'md', placeholder = s.searchPlaceholder, autoFocus = false, className }) {
    const router = useRouter();
    const [value, setValue] = useState(initialQuery);
    const [pending, startTransition] = useTransition();
    const lastSent = useRef(String(initialQuery || '').trim());

    useEffect(() => {
        if (!live) return undefined;
        const q = value.trim().slice(0, MAX_QUERY);
        if (q === lastSent.current || (q && q.length < MIN_QUERY)) return undefined;
        const timer = setTimeout(() => {
            lastSent.current = q;
            startTransition(() => router.replace(searchUrl(q), { scroll: false }));
        }, SEARCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [live, value, router]);

    const onSubmit = (event) => {
        event.preventDefault();
        const q = value.trim();
        if (q && q.length < MIN_QUERY) return;
        lastSent.current = q.slice(0, MAX_QUERY);
        startTransition(() => (live ? router.replace(searchUrl(q), { scroll: false }) : router.push(searchUrl(q))));
    };

    const clear = () => {
        setValue('');
        if (live) {
            lastSent.current = '';
            startTransition(() => router.replace('/help', { scroll: false }));
        }
    };

    return (
        <form role="search" action="/help" method="get" onSubmit={onSubmit} className={cx('w-full', className)} aria-busy={pending || undefined}>
            <label htmlFor="help-search" className="sr-only">
                {s.searchLabel}
            </label>
            <div
                className={cx(
                    'flex w-full items-center gap-2.5 rounded-pill border border-line-input bg-surface px-4',
                    size === 'lg' ? 'h-14' : 'h-11',
                    colorTransition,
                    'focus-within:border-2 focus-within:border-brand focus-within:px-[15px]',
                )}
            >
                <Search aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />
                <input
                    id="help-search"
                    name="q"
                    type="search"
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    maxLength={MAX_QUERY}
                    placeholder={placeholder}
                    autoComplete="off"
                    autoFocus={autoFocus}
                    className={cx('min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden', size === 'lg' ? 'text-body-lg' : 'text-body')}
                />
                {value ? (
                    <button type="button" onClick={clear} aria-label={s.clearSearch} className={cx('relative -mr-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-3 ui-hover:bg-hover ui-hover:text-ink', colorTransition, focusRing)}>
                        <X aria-hidden="true" size={16} />
                    </button>
                ) : null}
            </div>
        </form>
    );
}

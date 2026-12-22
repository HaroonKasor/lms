'use client';

import { useId } from 'react';
import Link from 'next/link';
import { ArrowRight, Search, Sparkles, X } from 'lucide-react';
import { cx } from '@/components/ui';
import { colorTransition, focusRing, touchTarget } from '@/components/ui/cx';
import { c } from './strings';

/**
 * Learner/FilterChip (191:893): 36 high pill. Active = blue/600 fill.
 * A toggle button, so its state is read out with aria-pressed.
 */
export function FilterChip({ active = false, onClick, children, className }) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={cx(
                'relative inline-flex h-9 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-pill border px-4 text-body font-medium',
                colorTransition,
                focusRing,
                touchTarget,
                active ? 'border-brand bg-brand text-on-brand ui-hover:bg-brand-strong' : 'border-line bg-surface text-ink-2 ui-hover:border-line-strong ui-hover:text-ink',
                className,
            )}
        >
            {children}
        </button>
    );
}

/** Active-filter chip with ×, B10.2 "Active filters" (447:14948). */
export function RemovableChip({ label, onRemove }) {
    return (
        <button
            type="button"
            onClick={onRemove}
            aria-label={c.removeFilter(label)}
            className={cx(
                'relative inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-pill bg-brand-soft py-1.5 pl-3 pr-2.5 text-body-sm font-medium text-brand-strong',
                colorTransition,
                focusRing,
                touchTarget,
                'ui-hover:bg-brand-tint',
            )}
        >
            <span className="truncate">{label}</span>
            <X aria-hidden="true" size={14} className="shrink-0" />
        </button>
    );
}

/** "ลองแบบนี้" suggestion (447:14962): outlined pill link. */
export function SuggestionChip({ href, onClick, children }) {
    return (
        <Link
            href={href}
            onClick={onClick}
            className={cx(
                'relative inline-flex min-h-10 items-center rounded-pill border border-line-strong px-4 text-body font-medium text-ink',
                colorTransition,
                focusRing,
                'ui-hover:bg-hover',
            )}
        >
            {children}
        </Link>
    );
}

/** "ลองถาม AI แทน" (447:14895): sparkles + underlined blue link to the AI finder. */
export function AskAiLink({ lead, className }) {
    return (
        <p className={cx('m-0 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-body', className)}>
            <Sparkles aria-hidden="true" size={lead ? 18 : 16} className="shrink-0 text-brand" />
            {lead ? <span className="text-ink">{lead}</span> : null}
            <Link href={c.askAiHref} className={cx('rounded-tag font-medium text-brand-strong underline underline-offset-4', focusRing, 'ui-hover:text-ink')}>
                {c.askAiInstead}
            </Link>
        </p>
    );
}

/** Small "text →" link, e.g. ล้างตัวกรอง in the rail (472:14598). */
export function ArrowButton({ onClick, children, className }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cx(
                'relative inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-tag text-body font-medium text-brand-strong',
                colorTransition,
                focusRing,
                touchTarget,
                'ui-hover:text-ink',
                className,
            )}
        >
            {children}
            <ArrowRight aria-hidden="true" size={16} />
        </button>
    );
}

/**
 * Search field. `variant="box"` is the B1.1 search area (66 high, radius 12,
 * dark send button); `variant="pill"` is the B10.1 bar (pill, blue send).
 * Leading search icon instead of the Figma "ถาม AI" pill: this box filters by
 * keywords, the AI finder is a separate link (see AskAiLink).
 */
export function SearchField({ value, onChange, onSubmit, onClear, label, placeholder, variant = 'box', inputRef, autoFocus = false }) {
    const id = useId();
    const pill = variant === 'pill';
    return (
        <form
            role="search"
            onSubmit={(event) => {
                event.preventDefault();
                onSubmit?.(value);
            }}
            className={cx(
                'flex w-full min-w-0 items-center gap-3 border bg-surface',
                colorTransition,
                'focus-within:border-brand focus-within:ring-1 focus-within:ring-brand',
                pill ? 'min-h-[62px] rounded-pill border-line-strong py-2.5 pl-[18px] pr-2.5' : 'min-h-14 rounded-field border-line-input py-1.5 pl-5 pr-1.5 sm:min-h-[66px] sm:py-2.5 sm:pr-2.5',
            )}
        >
            <label htmlFor={id} className="sr-only">
                {label}
            </label>
            <Search aria-hidden="true" size={20} className="shrink-0 text-ink-3" />
            <input
                ref={inputRef}
                id={id}
                type="search"
                name="q"
                value={value}
                maxLength={100}
                autoComplete="off"
                enterKeyHint="search"
                autoFocus={autoFocus}
                placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)}
                className={cx(
                    'h-10 min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3',
                    '[&::-webkit-search-cancel-button]:appearance-none',
                    pill ? 'text-body-lg' : 'text-body sm:text-body-lg',
                )}
            />
            {value ? (
                <button
                    type="button"
                    aria-label={c.clearSearch}
                    onClick={onClear}
                    className={cx('relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-3', colorTransition, focusRing, touchTarget, 'ui-hover:bg-hover ui-hover:text-ink')}
                >
                    <X aria-hidden="true" size={16} />
                </button>
            ) : null}
            <button
                type="submit"
                aria-label={c.searchSubmit}
                className={cx(
                    'relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-pill text-on-brand',
                    colorTransition,
                    focusRing,
                    pill ? 'size-10 bg-brand ui-hover:bg-brand-strong' : 'size-11 bg-inverse ui-hover:bg-ink-icon',
                )}
            >
                <ArrowRight aria-hidden="true" size={pill ? 18 : 20} />
            </button>
        </form>
    );
}

'use client';

import { createContext, useContext, useId, useRef, useState } from 'react';
import { cx, colorTransition } from './cx';

/**
 * Tabs with roving focus (WAI-ARIA tabs, automatic activation):
 * ← → move and select, Home / End jump, disabled tabs are skipped.
 *
 * variant "underline": Learner/PanelTab (151:42) — 48 high, active blue/700
 *   semibold with a 2px blue/600 underline.
 * variant "segment": Admin/Segment (154:2155) — muted track, selected chip
 *   on white with Shadow/XS.
 *
 * size "lg" (segment only): the larger Learner path tabs.
 *
 * <Tabs defaultValue="lessons" label="แผงบทเรียน">
 *   <TabList><Tab value="lessons">บทเรียน</Tab><Tab value="notes">โน้ต</Tab></TabList>
 *   <TabPanel value="lessons">…</TabPanel>
 * </Tabs>
 */

const TabsContext = createContext(null);

function useTabs() {
    const ctx = useContext(TabsContext);
    if (!ctx) throw new Error('Tab, TabList and TabPanel must be inside <Tabs>.');
    return ctx;
}

export default function Tabs({ value, defaultValue, onValueChange, variant = 'underline', size = 'md', label, className, children }) {
    const baseId = useId();
    const isControlled = value !== undefined;
    const [innerValue, setInnerValue] = useState(defaultValue ?? null);
    const current = isControlled ? value : innerValue;

    const select = (next) => {
        if (next === current) return;
        if (!isControlled) setInnerValue(next);
        onValueChange?.(next);
    };

    return (
        <TabsContext.Provider value={{ baseId, current, select, variant, size, label }}>
            <div className={cx('min-w-0', className)}>{children}</div>
        </TabsContext.Provider>
    );
}

export function TabList({ className, children }) {
    const { variant, label } = useTabs();
    const listRef = useRef(null);

    const onKeyDown = (event) => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (!keys.includes(event.key)) return;
        const tabs = Array.from(listRef.current?.querySelectorAll('[role="tab"]:not(:disabled)') || []);
        if (tabs.length === 0) return;
        const index = tabs.indexOf(document.activeElement);
        let next;
        if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else if (event.key === 'ArrowRight') next = index < 0 ? 0 : (index + 1) % tabs.length;
        else next = index < 0 ? tabs.length - 1 : (index - 1 + tabs.length) % tabs.length;
        event.preventDefault();
        tabs[next].focus();
        tabs[next].click();
    };

    return (
        <div
            ref={listRef}
            role="tablist"
            aria-label={label}
            aria-orientation="horizontal"
            onKeyDown={onKeyDown}
            className={cx(
                'min-w-0 max-w-full overflow-x-auto hide-scrollbar',
                variant === 'segment'
                    ? 'inline-flex gap-1 rounded-control-sm bg-muted p-1'
                    : 'flex shadow-[inset_0_-1px_0_var(--color-line)]',
                className,
            )}
        >
            {children}
        </div>
    );
}

export function Tab({ value, disabled = false, className, children, 'data-preview': preview }) {
    const { baseId, current, select, variant, size } = useTabs();
    const selected = current === value;

    const look =
        variant === 'segment'
            ? cx(
                  // size "lg": Learner path tabs (landing 413:12597) — 42 high, 14px, selected semibold with a border.
                  size === 'lg'
                      ? cx('h-[42px] max-sm:h-11 rounded-tag border px-5 text-body', selected ? 'border-line font-semibold' : 'border-transparent font-medium')
                      : 'h-8 max-sm:h-11 rounded-control-sm px-3 text-body-sm font-medium',
                  selected ? 'bg-surface text-ink shadow-elev-xs' : 'text-ink-2 ui-hover:text-ink',
              )
            : cx(
                  // The 2px underline paints over the list's 1px inset baseline.
                  'relative h-12 border-b-2 px-4 text-body',
                  selected
                      ? 'border-brand font-semibold text-brand-strong'
                      : 'border-transparent font-medium text-ink-2 ui-hover:text-ink',
              );

    return (
        <button
            type="button"
            role="tab"
            id={`${baseId}-tab-${value}`}
            aria-selected={selected}
            aria-controls={`${baseId}-panel-${value}`}
            tabIndex={selected ? 0 : -1}
            disabled={disabled || undefined}
            data-preview={preview}
            onClick={() => select(value)}
            className={cx(
                'inline-flex shrink-0 items-center justify-center whitespace-nowrap',
                disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
                colorTransition,
                // Inset ring: the tab list scrolls sideways and would clip an outer ring.
                'outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                look,
                className,
            )}
        >
            {children}
        </button>
    );
}

export function TabPanel({ value, className, children }) {
    const { baseId, current } = useTabs();
    if (current !== value) return null;
    return (
        <div
            role="tabpanel"
            id={`${baseId}-panel-${value}`}
            aria-labelledby={`${baseId}-tab-${value}`}
            tabIndex={0}
            className={cx('outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus', className)}
        >
            {children}
        </div>
    );
}

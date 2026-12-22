'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import Button from './Button';
import { useFieldControl } from './Field';
import { fieldBoxClasses } from './Input';
import { Portal, useFocusTrap } from './overlay';
import { cx, colorTransition } from './cx';
import {
    THAI_MONTHS,
    THAI_WEEKDAYS,
    THAI_WEEKDAYS_SHORT,
    formatThaiDate,
    parseIsoDate,
    toBuddhistYear,
    toIsoDate,
} from './format';
import { t } from './strings';

/**
 * Date range for report / admin filters. Figma "DateField + Calendar (พ.ศ.)"
 * (6:320): custom calendar popover, Thai month names, Buddhist-era year,
 * Sunday-first weeks, today outlined, chosen day filled (recoloured from the
 * old indigo to the current blue brand).
 *
 * The value is always ISO: { from: 'YYYY-MM-DD' | null, to: 'YYYY-MM-DD' | null }.
 * Only the text shown to people uses พ.ศ.
 *
 * Keyboard (WAI-ARIA date picker dialog): Enter / Space / ↓ on the field
 * opens it with focus on a day; ← → ±1 day, ↑ ↓ ±1 week, Home / End start /
 * end of week, PageUp / PageDown ±1 month (Shift: ±1 year), Enter / Space
 * pick (first the start, then the end); Esc closes and returns focus.
 */

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d, n) => {
    const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
};
const sameDay = (a, b) => Boolean(a && b) && a.getTime() === b.getTime();
const clampDate = (d, min, max) => (min && d < min ? min : max && d > max ? max : d);

function monthGrid(viewDate) {
    const first = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
    const start = addDays(first, -first.getDay());
    return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
}

export function presetRanges(today) {
    return [
        { key: '7', label: t.datePreset7, from: addDays(today, -6), to: today },
        { key: '30', label: t.datePreset30, from: addDays(today, -29), to: today },
        { key: '90', label: t.datePreset90, from: addDays(today, -89), to: today },
        { key: 'month', label: t.datePresetMonth, from: new Date(today.getFullYear(), today.getMonth(), 1), to: today },
    ];
}

export const formatRange = (range) => {
    const from = parseIsoDate(range?.from);
    const to = parseIsoDate(range?.to);
    if (!from) return '';
    return to ? `${formatThaiDate(from)} – ${formatThaiDate(to)}` : formatThaiDate(from);
};

export default function DateRangePicker({
    id,
    value,
    defaultValue = { from: null, to: null },
    onChange,
    min,
    max,
    name,
    placeholder = t.datePlaceholder,
    presets = true,
    today: todayProp,
    invalid,
    required,
    disabled,
    'aria-label': ariaLabel,
    'aria-describedby': describedBy,
    className,
}) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });
    const isControlled = value !== undefined;
    const [inner, setInner] = useState(defaultValue);
    const range = isControlled ? value || { from: null, to: null } : inner;
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const autoId = useId();
    const triggerId = field.id || `drp-${autoId}`;

    const commit = (next) => {
        if (!isControlled) setInner(next);
        onChange?.(next);
    };

    const text = formatRange(range);
    const labelledBy = field.labelId && !ariaLabel ? `${field.labelId} ${triggerId}` : undefined;

    return (
        <div className={cx('relative w-full min-w-0', className)}>
            <button
                ref={triggerRef}
                id={triggerId}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={ariaLabel ? `${ariaLabel}${text ? `: ${text}` : ''}` : undefined}
                aria-labelledby={labelledBy}
                aria-describedby={field.describedBy}
                disabled={field.disabled || undefined}
                onClick={() => setOpen((o) => !o)}
                onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' && !open) {
                        event.preventDefault();
                        setOpen(true);
                    }
                }}
                className={cx(
                    fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }),
                    'flex h-10 items-center gap-2 rounded-field pl-4 pr-3.5 text-left max-sm:h-11',
                    !field.disabled && 'cursor-pointer aria-expanded:border-brand aria-expanded:ring-1 aria-expanded:ring-brand',
                )}
            >
                <span className={cx('min-w-0 flex-1 truncate tabular-nums', !text && 'text-ink-3')}>{text || placeholder}</span>
                <CalendarDays aria-hidden="true" size={18} className="shrink-0 text-ink-3" />
            </button>
            {name ? (
                <>
                    <input type="hidden" name={`${name}From`} value={range.from || ''} />
                    <input type="hidden" name={`${name}To`} value={range.to || ''} />
                </>
            ) : null}
            {open ? (
                <Portal>
                    <CalendarPopover
                        anchorRef={triggerRef}
                        range={range}
                        min={parseIsoDate(min)}
                        max={parseIsoDate(max)}
                        today={parseIsoDate(todayProp) || (() => {
                            const now = new Date();
                            return new Date(now.getFullYear(), now.getMonth(), now.getDate());
                        })()}
                        presets={presets}
                        onClose={() => setOpen(false)}
                        onCommit={(next) => {
                            commit(next);
                            setOpen(false);
                        }}
                    />
                </Portal>
            ) : null}
        </div>
    );
}

function CalendarPopover({ anchorRef, range, min, max, today, presets, onClose, onCommit }) {
    const panelRef = useRef(null);
    const focusDayRef = useRef(null);
    const moveFocus = useRef(false);
    const titleId = useId();
    const statusId = useId();

    const initialFrom = parseIsoDate(range.from);
    const initialTo = parseIsoDate(range.to);
    const [draft, setDraft] = useState({ from: initialFrom, to: initialTo });
    const [focusDate, setFocusDate] = useState(clampDate(initialFrom || today, min, max));
    const [viewDate, setViewDate] = useState(focusDate);
    const [hoverDate, setHoverDate] = useState(null);

    useFocusTrap(panelRef, { initialFocusRef: focusDayRef });

    // Place under the field, inside the viewport.
    useLayoutEffect(() => {
        const anchor = anchorRef.current;
        const panel = panelRef.current;
        if (!anchor || !panel) return;
        const r = anchor.getBoundingClientRect();
        const h = panel.offsetHeight;
        let top = r.bottom + 4;
        if (top + h > window.innerHeight - 8 && r.top - h - 4 > 8) top = r.top - h - 4;
        const left = Math.min(Math.max(r.left, 8), window.innerWidth - panel.offsetWidth - 8);
        panel.style.top = `${Math.max(8, top)}px`;
        panel.style.left = `${left}px`;
    }, [anchorRef]);

    // Close on an outside pointer.
    useEffect(() => {
        const onPointerDown = (event) => {
            if (panelRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
            onClose();
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [anchorRef, onClose]);

    // Keyboard moves real focus to the new day after it renders.
    useEffect(() => {
        if (!moveFocus.current) return;
        moveFocus.current = false;
        focusDayRef.current?.focus();
    }, [focusDate]);

    const isDisabled = (d) => (min && d < min) || (max && d > max);

    const goTo = (d) => {
        const next = clampDate(d, min, max);
        moveFocus.current = true;
        setFocusDate(next);
        if (next.getMonth() !== viewDate.getMonth() || next.getFullYear() !== viewDate.getFullYear()) setViewDate(next);
    };

    const pick = (d) => {
        if (isDisabled(d)) return;
        if (!draft.from || draft.to) {
            setDraft({ from: d, to: null });
            return;
        }
        const from = d < draft.from ? d : draft.from;
        const to = d < draft.from ? draft.from : d;
        onCommit({ from: toIsoDate(from), to: toIsoDate(to) });
    };

    const onGridKeyDown = (event) => {
        const d = focusDate;
        const map = {
            ArrowLeft: () => addDays(d, -1),
            ArrowRight: () => addDays(d, 1),
            ArrowUp: () => addDays(d, -7),
            ArrowDown: () => addDays(d, 7),
            Home: () => addDays(d, -d.getDay()),
            End: () => addDays(d, 6 - d.getDay()),
            PageUp: () => addMonths(d, event.shiftKey ? -12 : -1),
            PageDown: () => addMonths(d, event.shiftKey ? 12 : 1),
        };
        if (map[event.key]) {
            event.preventDefault();
            goTo(map[event.key]());
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            pick(d);
        }
    };

    const onPanelKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
            anchorRef.current?.focus();
        }
    };

    const preview = draft.from && !draft.to ? hoverDate || focusDate : null;
    const lo = draft.to ? draft.from : preview && preview < draft.from ? preview : draft.from;
    const hi = draft.to ? draft.to : preview && preview > draft.from ? preview : draft.from;

    const weeks = monthGrid(viewDate);
    const monthTitle = `${THAI_MONTHS[viewDate.getMonth()]} ${toBuddhistYear(viewDate.getFullYear())}`;

    return (
        <div
            ref={panelRef}
            role="dialog"
            aria-modal="false"
            aria-labelledby={titleId}
            data-overlay-root=""
            tabIndex={-1}
            onKeyDown={onPanelKeyDown}
            style={{ top: -9999, left: -9999 }}
            className="fixed z-[60] flex w-max max-w-screen-inset flex-col gap-3 rounded-popover border border-line bg-surface p-3 shadow-elev-md outline-none animate-pop-in motion-reduce:animate-none sm:flex-row"
        >
            {presets ? (
                <div role="group" aria-label={t.datePresets} className="flex flex-wrap gap-1.5 sm:w-32 sm:flex-col sm:border-r sm:border-line-subtle sm:pr-3">
                    {presetRanges(today).map((p) => (
                        <button
                            key={p.key}
                            type="button"
                            onClick={() => onCommit({ from: toIsoDate(clampDate(p.from, min, max)), to: toIsoDate(clampDate(p.to, min, max)) })}
                            className={cx(
                                'min-h-9 cursor-pointer rounded-control-sm px-3 text-left text-body-sm text-ink outline-none max-sm:min-h-11 max-sm:border max-sm:border-line',
                                colorTransition,
                                'ui-hover:bg-hover ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-focus',
                            )}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>
            ) : null}

            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                    <Button variant="ghost" size="sm" icon={ChevronLeft} aria-label={t.datePrevMonth} onClick={() => setViewDate((v) => addMonths(v, -1))} />
                    <h2 id={titleId} aria-live="polite" className="m-0 text-body font-semibold text-ink">
                        {monthTitle}
                    </h2>
                    <Button variant="ghost" size="sm" icon={ChevronRight} aria-label={t.dateNextMonth} onClick={() => setViewDate((v) => addMonths(v, 1))} />
                </div>

                <table role="grid" aria-labelledby={titleId} aria-describedby={statusId} onKeyDown={onGridKeyDown} className="border-collapse">
                    <thead>
                        <tr>
                            {THAI_WEEKDAYS_SHORT.map((d, i) => (
                                <th key={d} scope="col" abbr={THAI_WEEKDAYS[i]} className="h-8 w-10 text-center text-caption font-medium text-ink-3">
                                    {d}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {weeks.map((week) => (
                            <tr key={toIsoDate(week[0])}>
                                {week.map((day) => {
                                    const iso = toIsoDate(day);
                                    const outside = day.getMonth() !== viewDate.getMonth();
                                    const disabled = isDisabled(day);
                                    const isEnd = sameDay(day, lo) || sameDay(day, hi);
                                    const inRange = lo && hi && day > lo && day < hi;
                                    const isToday = sameDay(day, today);
                                    const focused = sameDay(day, focusDate);
                                    return (
                                        <td key={iso} role="gridcell" aria-selected={isEnd || inRange ? true : undefined} className={cx('p-0.5', inRange && 'bg-brand-soft')}>
                                            <button
                                                ref={focused ? focusDayRef : undefined}
                                                type="button"
                                                data-date={iso}
                                                tabIndex={focused ? 0 : -1}
                                                aria-label={formatThaiDate(day, { long: true })}
                                                aria-current={isToday ? 'date' : undefined}
                                                aria-disabled={disabled || undefined}
                                                onClick={() => {
                                                    setFocusDate(day);
                                                    pick(day);
                                                }}
                                                onMouseEnter={() => setHoverDate(day)}
                                                onMouseLeave={() => setHoverDate(null)}
                                                className={cx(
                                                    'inline-flex size-9 items-center justify-center rounded-control-sm text-body tabular-nums outline-none',
                                                    colorTransition,
                                                    'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-1 ui-focus-visible:outline-focus',
                                                    disabled
                                                        ? 'cursor-not-allowed text-ink-disabled line-through'
                                                        : isEnd
                                                          ? 'cursor-pointer bg-brand font-semibold text-on-brand'
                                                          : cx(
                                                                'cursor-pointer ui-hover:bg-hover',
                                                                outside ? 'text-ink-disabled' : 'text-ink',
                                                                isToday && 'border border-brand-line text-brand-strong',
                                                            ),
                                                )}
                                            >
                                                {day.getDate()}
                                            </button>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>

                <div className="flex items-center justify-between gap-2 border-t border-line-subtle pt-2">
                    <p id={statusId} aria-live="polite" className="m-0 min-w-0 text-caption text-ink-2">
                        {draft.from && !draft.to ? `${formatThaiDate(draft.from)} → ${t.datePickEnd}` : formatRange({ from: range.from, to: range.to })}
                    </p>
                    <Button variant="ghost" size="sm" leadingIcon={X} onClick={() => onCommit({ from: null, to: null })}>
                        {t.dateClear}
                    </Button>
                </div>
            </div>
        </div>
    );
}

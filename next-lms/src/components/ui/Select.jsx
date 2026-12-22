'use client';

import { forwardRef, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cx, colorTransition } from './cx';
import { useFieldControl } from './Field';
import { fieldBoxClasses } from './Input';
import { t } from './strings';

/**
 * Themed dropdown (never the browser's native <select>).
 * Figma: Admin v2/FormSelect (527:19526), Admin v2/FilterSelect (527:19534)
 * for the trigger, Admin v2/Menu (527:19603) for the list.
 *
 * Keyboard (WAI-ARIA select-only combobox): Enter / Space / ↓ / ↑ open,
 * ↑ ↓ Home End move, Enter / Space pick, Esc closes, Tab picks nothing and leaves,
 * typing a letter jumps to the next option that starts with it.
 *
 * options: [{ value: string, label: string, disabled?: boolean }]
 *
 * size: 'md' (40, grows to 44 on phones) or 'lg' (44, learner sort bar).
 * pill: round ends (catalogue sort, Learner/FilterSelect).
 */
const LIST_MAX = 256; // max-h-64
const GAP = 8;

/**
 * Pick the side with room for the list (exported for tests). Below when it
 * fits; otherwise the roomier side, with the height clamped so the list
 * never runs past the viewport.
 */
export function listPlacement(root, optionCount, viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight) {
    if (!root || !viewportHeight || typeof root.getBoundingClientRect !== 'function') return { side: 'down', maxHeight: null };
    const rect = root.getBoundingClientRect();
    const wanted = Math.min(LIST_MAX, Math.max(1, optionCount) * 36 + 14);
    const below = viewportHeight - rect.bottom - GAP;
    const above = rect.top - GAP;
    if (below >= wanted) return { side: 'down', maxHeight: null };
    if (above >= wanted) return { side: 'up', maxHeight: null };
    const side = above > below ? 'up' : 'down';
    return { side, maxHeight: Math.max(96, Math.floor(side === 'up' ? above : below)) };
}

const Select = forwardRef(function Select(
    {
        id,
        options = [],
        value,
        defaultValue,
        onChange,
        placeholder = t.selectPlaceholder,
        prefix,
        size = 'md',
        pill = false,
        name,
        invalid,
        required,
        disabled,
        className,
        'aria-label': ariaLabel,
        'aria-labelledby': ariaLabelledBy,
        'aria-describedby': describedBy,
        'data-preview': preview,
    },
    ref,
) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });
    const autoId = useId();
    const triggerId = field.id || `select-${autoId}`;
    const listId = `${triggerId}-list`;

    const isControlled = value !== undefined;
    const [innerValue, setInnerValue] = useState(defaultValue ?? null);
    const selectedValue = isControlled ? value : innerValue;
    const selectedIndex = options.findIndex((o) => o.value === selectedValue);
    const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    // Where the list opens: below by default; above, or shorter, when the viewport has no room.
    const [placement, setPlacement] = useState({ side: 'down', maxHeight: null });
    const rootRef = useRef(null);
    const listRef = useRef(null);
    const typeahead = useRef({ text: '', at: 0 });

    const enabledIndexes = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

    // Close when a pointer goes down outside the control.
    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event) => {
            if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [open]);

    // Keep the active option in view while moving with the keyboard.
    useEffect(() => {
        if (!open || activeIndex < 0 || !listRef.current) return;
        const el = listRef.current.querySelector(`[data-index="${activeIndex}"]`);
        el?.scrollIntoView?.({ block: 'nearest' });
    }, [open, activeIndex]);

    const openList = (startIndex) => {
        if (field.disabled) return;
        const fallback = selectedIndex >= 0 ? selectedIndex : enabledIndexes[0] ?? -1;
        setActiveIndex(startIndex ?? fallback);
        setPlacement(listPlacement(rootRef.current, options.length));
        setOpen(true);
    };

    const pick = (index) => {
        const option = options[index];
        if (!option || option.disabled) return;
        if (!isControlled) setInnerValue(option.value);
        setOpen(false);
        if (option.value !== selectedValue) onChange?.(option.value, option);
    };

    const move = (step) => {
        if (enabledIndexes.length === 0) return;
        const pos = enabledIndexes.indexOf(activeIndex);
        const next = pos < 0 ? (step > 0 ? 0 : enabledIndexes.length - 1) : Math.min(Math.max(pos + step, 0), enabledIndexes.length - 1);
        setActiveIndex(enabledIndexes[next]);
    };

    const jumpByText = (char) => {
        const now = Date.now();
        const state = typeahead.current;
        state.text = now - state.at > 600 ? char : state.text + char;
        state.at = now;
        const query = state.text.toLocaleLowerCase('th');
        const start = open ? activeIndex + 1 : selectedIndex + 1;
        const ordered = [...options.keys()].map((k) => (k + start) % options.length);
        const hit = ordered.find((i) => !options[i].disabled && String(options[i].label).toLocaleLowerCase('th').startsWith(query));
        if (hit === undefined) return;
        if (open) setActiveIndex(hit);
        else pick(hit);
    };

    const onKeyDown = (event) => {
        if (field.disabled) return;
        const { key } = event;
        if (!open) {
            if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
                event.preventDefault();
                openList();
            } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
                jumpByText(key);
            }
            return;
        }
        switch (key) {
            case 'ArrowDown':
                event.preventDefault();
                move(1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                move(-1);
                break;
            case 'Home':
                event.preventDefault();
                setActiveIndex(enabledIndexes[0] ?? -1);
                break;
            case 'End':
                event.preventDefault();
                setActiveIndex(enabledIndexes[enabledIndexes.length - 1] ?? -1);
                break;
            case 'Enter':
            case ' ':
                event.preventDefault();
                pick(activeIndex);
                break;
            case 'Escape':
                event.preventDefault();
                setOpen(false);
                break;
            case 'Tab':
                setOpen(false);
                break;
            default:
                if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) jumpByText(key);
        }
    };

    const labelledBy = ariaLabelledBy || (field.labelId && !ariaLabel ? `${field.labelId} ${triggerId}` : undefined);

    return (
        <div ref={rootRef} className={cx('relative w-full min-w-0', className)}>
            <button
                ref={ref}
                id={triggerId}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={listId}
                aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
                aria-label={ariaLabel}
                aria-labelledby={labelledBy}
                aria-describedby={field.describedBy}
                aria-invalid={field.invalid || undefined}
                aria-required={field.required || undefined}
                disabled={field.disabled || undefined}
                data-preview={preview}
                onClick={() => (open ? setOpen(false) : openList())}
                onKeyDown={onKeyDown}
                className={cx(
                    fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }),
                    'flex items-center gap-1.5 text-left',
                    size === 'lg' ? 'h-11 pl-[18px] pr-4' : 'h-10 max-sm:h-11 pl-4 pr-3.5',
                    pill ? 'rounded-pill' : 'rounded-field',
                    !field.disabled && 'cursor-pointer aria-expanded:border-brand aria-expanded:ring-1 aria-expanded:ring-brand',
                )}
            >
                {prefix ? <span className="shrink-0 text-ink-2">{prefix}</span> : null}
                <span
                    className={cx(
                        'min-w-0 flex-1 truncate',
                        field.disabled ? 'text-ink-disabled' : !selected && 'text-ink-3',
                        selected && prefix && 'font-medium',
                    )}
                >
                    {selected ? selected.label : placeholder}
                </span>
                <ChevronDown
                    aria-hidden="true"
                    size={18}
                    className={cx(
                        'shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none',
                        open && 'rotate-180',
                    )}
                />
            </button>

            {name ? <input type="hidden" name={name} value={selectedValue ?? ''} /> : null}

            <ul
                ref={listRef}
                id={listId}
                role="listbox"
                aria-labelledby={labelledBy}
                aria-label={ariaLabel}
                tabIndex={-1}
                hidden={!open}
                style={placement.maxHeight ? { maxHeight: placement.maxHeight } : undefined}
                data-placement={placement.side}
                className={cx(
                    'absolute left-0 right-0 z-30 max-h-64 overflow-auto rounded-popover border border-line bg-surface p-1.5 shadow-elev-md',
                    placement.side === 'up' ? 'bottom-full mb-1' : 'top-full mt-1',
                )}
            >
                {options.length === 0 ? (
                    <li className="px-3 py-2 text-body text-ink-3">{t.noOptions}</li>
                ) : (
                    options.map((option, index) => {
                        const isSelected = index === selectedIndex;
                        const isActive = index === activeIndex;
                        return (
                            <li
                                key={option.value}
                                id={`${listId}-${index}`}
                                data-index={index}
                                role="option"
                                aria-selected={isSelected}
                                aria-disabled={option.disabled || undefined}
                                // Keep focus on the trigger while choosing with the mouse.
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => pick(index)}
                                onMouseMove={() => !option.disabled && activeIndex !== index && setActiveIndex(index)}
                                className={cx(
                                    'flex min-h-9 max-sm:min-h-11 items-center gap-2.5 rounded-control px-3 text-body',
                                    colorTransition,
                                    option.disabled
                                        ? 'cursor-not-allowed text-ink-disabled'
                                        : cx('cursor-pointer', isSelected ? 'text-brand-strong font-medium' : 'text-ink'),
                                    isActive && !option.disabled && 'bg-hover',
                                )}
                            >
                                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                                {isSelected ? <Check aria-hidden="true" size={16} className="shrink-0 text-brand" /> : null}
                            </li>
                        );
                    })
                )}
            </ul>
        </div>
    );
});

export default Select;

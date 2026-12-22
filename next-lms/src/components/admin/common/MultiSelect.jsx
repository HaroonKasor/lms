'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { cx, fieldBoxClasses, useFieldControl } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { common as s } from './strings';

/**
 * Multi-pick combobox with chips (Figma step 2 "ผู้สอน *" / "คอร์สที่ต้องเรียนก่อน":
 * chips with × inside a 40px field, chevron on the right). Never the native
 * <select multiple>.
 *
 * Keyboard (WAI-ARIA combobox + listbox): type to filter, ↓ ↑ move, Enter
 * toggles the active option, Esc closes, Backspace in an empty input removes
 * the last chip. Each chip's × is a real button.
 *
 * options: [{ value: string, label: string, disabled?: boolean }]
 * value:   string[]
 */
export default function MultiSelect({ id, options = [], value = [], onChange, placeholder = s.multiPlaceholder, invalid, required, disabled, 'aria-describedby': describedBy, max }) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });
    const autoId = useId();
    const listId = `${autoId}-list`;
    const inputRef = useRef(null);
    const rootRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);

    const selected = useMemo(() => new Set(value.map(String)), [value]);
    const byValue = useMemo(() => new Map(options.map((o) => [String(o.value), o])), [options]);
    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
    }, [options, query]);
    const activeIndex = Math.min(active, Math.max(0, filtered.length - 1));

    useEffect(() => {
        if (!open) return undefined;
        const onDown = (event) => {
            if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
        };
        document.addEventListener('pointerdown', onDown);
        return () => document.removeEventListener('pointerdown', onDown);
    }, [open]);

    const toggle = (option) => {
        if (!option || option.disabled) return;
        const key = String(option.value);
        if (selected.has(key)) onChange?.(value.filter((v) => String(v) !== key));
        else if (!max || value.length < max) onChange?.([...value, key]);
        setQuery('');
        inputRef.current?.focus();
    };
    const remove = (key) => {
        onChange?.(value.filter((v) => String(v) !== String(key)));
        inputRef.current?.focus();
    };

    const onKeyDown = (event) => {
        if (field.disabled) return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!open) setOpen(true);
            else setActive((i) => Math.min(i + 1, filtered.length - 1));
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            setActive((i) => Math.max(i - 1, 0));
        } else if (event.key === 'Enter') {
            if (open && filtered[activeIndex]) {
                event.preventDefault();
                toggle(filtered[activeIndex]);
            }
        } else if (event.key === 'Escape') {
            if (open) {
                event.preventDefault();
                setOpen(false);
            }
        } else if (event.key === 'Backspace' && !query && value.length > 0) {
            remove(value[value.length - 1]);
        }
    };

    const activeOptionId = open && filtered[activeIndex] ? `${autoId}-opt-${activeIndex}` : undefined;

    return (
        <div ref={rootRef} className="relative min-w-0">
            <div
                onClick={() => {
                    if (field.disabled) return;
                    inputRef.current?.focus();
                    setOpen(true);
                }}
                className={cx(
                    fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }),
                    'flex min-h-10 cursor-text flex-wrap items-center gap-1.5 rounded-field-multi py-1.5 pl-3 pr-9 max-sm:min-h-11',
                )}
            >
                {value.map((key) => {
                    const option = byValue.get(String(key));
                    const label = option?.label ?? String(key);
                    return (
                        <span key={key} className="inline-flex h-7 max-w-full items-center gap-1 rounded-tag border border-line bg-subtle pl-2 pr-1 text-body-sm text-ink">
                            <span className="truncate">{label}</span>
                            <button
                                type="button"
                                aria-label={s.multiRemove(label)}
                                disabled={field.disabled}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    remove(key);
                                }}
                                className={cx('inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-tag text-ink-3', colorTransition, focusRing, 'ui-hover:bg-muted ui-hover:text-ink')}
                            >
                                <X aria-hidden="true" size={14} />
                            </button>
                        </span>
                    );
                })}
                <input
                    ref={inputRef}
                    id={field.id}
                    type="text"
                    role="combobox"
                    autoComplete="off"
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={activeOptionId}
                    aria-invalid={field.invalid || undefined}
                    aria-required={field.required || undefined}
                    aria-describedby={field.describedBy}
                    disabled={field.disabled || undefined}
                    value={query}
                    placeholder={value.length === 0 ? placeholder : ''}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setActive(0);
                        setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={onKeyDown}
                    className="h-7 min-w-[6rem] flex-1 border-0 bg-transparent px-1 text-body text-ink outline-none placeholder:text-ink-3"
                />
                <ChevronDown aria-hidden="true" size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3" />
            </div>
            {open && !field.disabled ? (
                <ul
                    id={listId}
                    role="listbox"
                    aria-multiselectable="true"
                    className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 m-0 max-h-64 list-none overflow-y-auto rounded-popover border border-line bg-surface p-1.5 shadow-elev-md"
                >
                    {filtered.length === 0 ? (
                        <li className="px-3 py-2 text-body-sm text-ink-3">{options.length === 0 ? s.multiEmpty : s.multiNoMatch}</li>
                    ) : (
                        filtered.map((option, index) => {
                            const isSelected = selected.has(String(option.value));
                            return (
                                <li
                                    key={option.value}
                                    id={`${autoId}-opt-${index}`}
                                    role="option"
                                    aria-selected={isSelected}
                                    aria-disabled={option.disabled || undefined}
                                    onPointerDown={(event) => event.preventDefault()}
                                    onClick={() => toggle(option)}
                                    onPointerMove={() => setActive(index)}
                                    className={cx(
                                        'flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-3 text-body',
                                        option.disabled ? 'cursor-not-allowed text-ink-disabled' : 'text-ink',
                                        index === activeIndex && !option.disabled && 'bg-hover',
                                    )}
                                >
                                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                                    {isSelected ? <Check aria-hidden="true" size={16} className="shrink-0 text-brand" /> : null}
                                </li>
                            );
                        })
                    )}
                </ul>
            ) : null}
        </div>
    );
}

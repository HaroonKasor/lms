'use client';

import { useId, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { cx, colorTransition } from './cx';
import { useFieldControl } from './Field';
import { t } from './strings';

/**
 * Figma Learner/Star (201:2188): full = amber/500, empty = gray/300;
 * 16px in lists, 32px in the picker. Always paired with a number or text.
 */

const SIZES = { sm: 14, md: 16, lg: 32 };

/** Read-only rating, half stars supported. Reads as "4.5 จาก 5". */
export function Stars({ value = 0, size = 'md', showValue = false, className }) {
    const px = SIZES[size] || size;
    const v = Math.max(0, Math.min(5, Math.round(Number(value) * 2) / 2));
    const label = t.ratingOutOf(v.toLocaleString('th-TH', { maximumFractionDigits: 1 }));
    return (
        <span className={cx('inline-flex items-center gap-1.5', className)}>
            <span role="img" aria-label={label} className="inline-flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => {
                    const fill = v >= n ? 1 : v >= n - 0.5 ? 0.5 : 0;
                    return (
                        <span key={n} aria-hidden="true" className="relative inline-flex shrink-0" style={{ width: px, height: px }}>
                            <Star size={px} strokeWidth={0} className="absolute inset-0 fill-line-strong" />
                            {fill > 0 ? (
                                <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: fill === 1 ? '100%' : '50%' }}>
                                    <Star size={px} strokeWidth={0} className="fill-warn" />
                                </span>
                            ) : null}
                        </span>
                    );
                })}
            </span>
            {showValue ? (
                <span aria-hidden="true" className="text-body-sm font-medium text-ink tabular-nums">
                    {v.toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                </span>
            ) : null}
        </span>
    );
}

/**
 * Rating picker with radio-group semantics (WAI-ARIA radio group):
 * Tab enters on the chosen star (or the first), ← ↓ / → ↑ move and pick,
 * Home / End jump, Space / Enter pick the focused star.
 */
export function StarsInput({ value, defaultValue = 0, onChange, label = t.ratingInput, size = 'lg', disabled: disabledProp, invalid: invalidProp, describedBy: describedByProp, className }) {
    // Inside <Field> the field label names the group and its error describes it.
    const field = useFieldControl({ invalid: invalidProp, disabled: disabledProp, describedBy: describedByProp });
    const { invalid, disabled, describedBy } = field;
    const isControlled = value !== undefined;
    const [inner, setInner] = useState(defaultValue);
    const current = isControlled ? value : inner;
    const [hover, setHover] = useState(0);
    const refs = useRef([]);
    const labelId = useId();
    const px = SIZES[size] || size;

    const pick = (n, focus = false) => {
        if (disabled) return;
        if (!isControlled) setInner(n);
        onChange?.(n);
        if (focus) refs.current[n - 1]?.focus();
    };

    const onKeyDown = (event, n) => {
        let next = null;
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = n >= 5 ? 1 : n + 1;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = n <= 1 ? 5 : n - 1;
        else if (event.key === 'Home') next = 1;
        else if (event.key === 'End') next = 5;
        else if (event.key === ' ' || event.key === 'Enter') next = n;
        if (next === null) return;
        event.preventDefault();
        pick(next, true);
    };

    const shown = hover || current;
    const tabStop = current >= 1 ? current : 1;

    return (
        <div className={cx('inline-flex flex-col gap-1.5', className)}>
            {field.labelId ? null : (
                <span id={labelId} className="sr-only">
                    {label}
                </span>
            )}
            <div
                role="radiogroup"
                aria-labelledby={field.labelId || labelId}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                aria-disabled={disabled || undefined}
                className="inline-flex items-center gap-1"
                onMouseLeave={() => setHover(0)}
            >
                {[1, 2, 3, 4, 5].map((n) => (
                    <button
                        key={n}
                        ref={(node) => {
                            refs.current[n - 1] = node;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={current === n}
                        aria-label={t.ratingStar(n)}
                        tabIndex={n === tabStop ? 0 : -1}
                        disabled={disabled || undefined}
                        onClick={() => pick(n)}
                        onKeyDown={(event) => onKeyDown(event, n)}
                        onMouseEnter={() => !disabled && setHover(n)}
                        className={cx(
                            'relative inline-flex cursor-pointer items-center justify-center rounded-control-sm p-1 outline-none disabled:cursor-not-allowed disabled:opacity-40',
                            'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-focus',
                            colorTransition,
                        )}
                    >
                        <Star
                            aria-hidden="true"
                            size={px}
                            strokeWidth={0}
                            className={cx(colorTransition, n <= shown ? 'fill-warn' : invalid ? 'fill-danger-line/40' : 'fill-line-strong')}
                        />
                    </button>
                ))}
            </div>
        </div>
    );
}

export default Stars;

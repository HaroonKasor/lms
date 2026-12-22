'use client';

import { forwardRef } from 'react';
import { cx, colorTransition } from './cx';
import { useFieldControl } from './Field';

/**
 * Shared box style for text-like controls (Input, Select trigger, Textarea).
 * Figma: Admin v2/TextField field — 40 high, radius 12, border/input,
 * error = 2px border/danger. Focus = 2px blue/600 (Learner/SearchField Focused).
 */
export function fieldBoxClasses({ invalid = false, disabled = false } = {}) {
    // Branches are exclusive on purpose: without tailwind-merge, two classes
    // for the same property would be resolved by stylesheet order.
    let state;
    if (disabled) state = 'cursor-not-allowed bg-muted text-ink-disabled border-line';
    else if (invalid) state = 'bg-surface text-ink border-danger-line ring-1 ring-danger-line';
    else state = 'bg-surface text-ink border-line-input ui-hover:border-ink-3';

    return cx(
        'w-full min-w-0 text-body border outline-none',
        colorTransition,
        state,
        !disabled && 'ui-focus:border-brand ui-focus:ring-1 ui-focus:ring-brand',
    );
}

const Input = forwardRef(function Input(
    { id, type = 'text', invalid, required, disabled, className, 'aria-describedby': describedBy, leadingIcon: LeadingIcon, ...rest },
    ref,
) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });

    const input = (
        <input
            ref={ref}
            id={field.id}
            type={type}
            required={field.required || undefined}
            disabled={field.disabled || undefined}
            aria-invalid={field.invalid || undefined}
            aria-describedby={field.describedBy}
            className={cx(
                fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }),
                'h-10 max-sm:h-11 rounded-field placeholder:text-ink-3',
                // Pill corners need about a radius of side room so text never touches the curve.
                LeadingIcon ? 'pl-11 pr-4' : 'px-4',
                className,
            )}
            {...rest}
        />
    );

    if (!LeadingIcon) return input;

    return (
        <div className="relative w-full min-w-0">
            <LeadingIcon
                aria-hidden="true"
                size={18}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3"
            />
            {input}
        </div>
    );
});

export default Input;

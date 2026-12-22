'use client';

import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { Check, Minus } from 'lucide-react';
import { cx, colorTransition, focusRing } from './cx';
import { useFieldControl } from './Field';

/**
 * Native checkbox with the Figma look (Admin v2/Checkbox 541:19889):
 * 16px box, radius 6, border/input; checked = blue/600 with a check.
 * `indeterminate` draws a dash (partial selection, e.g. "select all" in a table head).
 * Space toggles it natively; the whole row (box + label) is clickable.
 */
const Checkbox = forwardRef(function Checkbox(
    { label, indeterminate = false, invalid: invalidProp, disabled: disabledProp, className, id: idProp, 'aria-describedby': describedByProp, ...rest },
    forwardedRef,
) {
    // Inside <Field error=…> the error line is linked automatically.
    const field = useFieldControl({ id: idProp, invalid: invalidProp, disabled: disabledProp, describedBy: describedByProp });
    const { id, invalid, disabled } = field;
    const innerRef = useRef(null);

    const setRefs = useCallback(
        (node) => {
            innerRef.current = node;
            if (typeof forwardedRef === 'function') forwardedRef(node);
            else if (forwardedRef) forwardedRef.current = node;
        },
        [forwardedRef],
    );

    useEffect(() => {
        if (innerRef.current) innerRef.current.indeterminate = Boolean(indeterminate);
    }, [indeterminate]);

    let boxState;
    if (disabled) boxState = 'border-line bg-muted checked:bg-ink-disabled checked:border-ink-disabled indeterminate:bg-ink-disabled indeterminate:border-ink-disabled';
    else if (invalid) boxState = 'border-danger-line bg-surface checked:bg-brand checked:border-brand indeterminate:bg-brand indeterminate:border-brand';
    else boxState = 'border-line-input bg-surface ui-hover:border-ink-3 checked:bg-brand checked:border-brand checked:ui-hover:bg-brand-strong checked:ui-hover:border-brand-strong indeterminate:bg-brand indeterminate:border-brand';

    const box = (
        <span className="relative mt-[3px] inline-flex size-4 shrink-0 max-sm:mt-0">
            <input
                ref={setRefs}
                id={id}
                type="checkbox"
                disabled={disabled || undefined}
                aria-invalid={invalid || undefined}
                aria-describedby={field.describedBy}
                className={cx(
                    'peer m-0 size-4 appearance-none rounded-tag border',
                    disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                    colorTransition,
                    focusRing,
                    boxState,
                )}
                {...rest}
            />
            {indeterminate ? (
                <Minus
                    aria-hidden="true"
                    size={12}
                    strokeWidth={3}
                    className="pointer-events-none absolute inset-0 m-auto text-on-brand"
                />
            ) : (
                <Check
                    aria-hidden="true"
                    size={12}
                    strokeWidth={3}
                    className="pointer-events-none absolute inset-0 m-auto hidden text-on-brand peer-checked:block"
                />
            )}
        </span>
    );

    if (!label) {
        return <span className={cx('relative inline-flex', className)}>{box}</span>;
    }

    return (
        <label
            className={cx(
                'inline-flex items-start gap-2 text-body max-sm:min-h-11 max-sm:items-center',
                disabled ? 'cursor-not-allowed text-ink-disabled' : 'cursor-pointer text-ink',
                className,
            )}
        >
            {box}
            <span className="min-w-0">{label}</span>
        </label>
    );
});

export default Checkbox;

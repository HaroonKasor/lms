'use client';

import { useId, useState } from 'react';
import { cx, colorTransition, focusRing } from './cx';
import { FieldError, Label } from './Field';

/**
 * Native radios in a fieldset (Figma Admin/Radio 154:2150): 16px circle,
 * selected = blue/600 ring with a white centre. Options stack with a 10px gap.
 * Arrow keys move the choice natively; Tab enters and leaves the group.
 *
 * options: [{ value: string, label: string, disabled?: boolean, preview?: 'hover' | 'focus' }]
 * (`preview` only forces a look for the /dev/ui gallery.)
 *
 * labelClassName: replaces the group label's text style, e.g. the catalogue
 * filter title "text-body font-semibold text-ink" (Figma 472:14547).
 */
export default function RadioGroup({
    label,
    name,
    options = [],
    value,
    defaultValue,
    onChange,
    required = false,
    disabled = false,
    error,
    orientation = 'vertical',
    className,
    labelClassName,
}) {
    const autoId = useId();
    const groupName = name || `radio-${autoId}`;
    const labelId = `${groupName}-label`;
    const errorId = error ? `${groupName}-error` : undefined;

    const isControlled = value !== undefined;
    const [innerValue, setInnerValue] = useState(defaultValue ?? null);
    const current = isControlled ? value : innerValue;

    const handleChange = (next) => {
        if (!isControlled) setInnerValue(next);
        onChange?.(next);
    };

    return (
        <fieldset
            aria-labelledby={label ? labelId : undefined}
            aria-describedby={errorId}
            aria-invalid={error ? true : undefined}
            disabled={disabled || undefined}
            className={cx('m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0', className)}
        >
            {label ? (
                <Label as="span" id={labelId} required={required} textClassName={labelClassName || undefined}>
                    {label}
                </Label>
            ) : null}
            <div
                className={cx(
                    'flex',
                    orientation === 'horizontal' ? 'flex-row flex-wrap gap-x-6 gap-y-2.5' : 'flex-col gap-2.5 max-sm:gap-0',
                )}
            >
                {options.map((option) => {
                    const isDisabled = disabled || option.disabled;
                    let ring;
                    if (isDisabled) ring = 'border-line bg-muted checked:border-[5px] checked:border-ink-disabled';
                    else if (error) ring = 'border-danger-line bg-surface checked:border-[5px] checked:border-brand';
                    else ring = 'border-line-input bg-surface ui-hover:border-ink-3 checked:border-[5px] checked:border-brand checked:ui-hover:border-brand-strong';
                    return (
                        <label
                            key={option.value}
                            className={cx(
                                'inline-flex items-start gap-2 text-body max-sm:min-h-11 max-sm:items-center',
                                isDisabled ? 'cursor-not-allowed text-ink-disabled' : 'cursor-pointer text-ink',
                            )}
                        >
                            <input
                                type="radio"
                                name={groupName}
                                value={option.value}
                                checked={current === option.value}
                                disabled={isDisabled || undefined}
                                required={required || undefined}
                                onChange={() => handleChange(option.value)}
                                data-preview={option.preview}
                                className={cx(
                                    'm-0 mt-[3px] size-4 shrink-0 appearance-none rounded-pill border max-sm:mt-0',
                                    isDisabled ? 'cursor-not-allowed' : 'cursor-pointer',
                                    colorTransition,
                                    focusRing,
                                    ring,
                                )}
                            />
                            <span className="min-w-0">{option.label}</span>
                        </label>
                    );
                })}
            </div>
            <FieldError id={errorId}>{error}</FieldError>
        </fieldset>
    );
}

'use client';

import { forwardRef } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';
import { fieldBoxClasses } from './Input';

// Figma: Admin v2/TextArea (541:19883) — 88 high, radius 16, padding 12 / 8.
const Textarea = forwardRef(function Textarea(
    { id, invalid, required, disabled, rows = 3, className, 'aria-describedby': describedBy, ...rest },
    ref,
) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });

    return (
        <textarea
            ref={ref}
            id={field.id}
            rows={rows}
            required={field.required || undefined}
            disabled={field.disabled || undefined}
            aria-invalid={field.invalid || undefined}
            aria-describedby={field.describedBy}
            className={cx(
                fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }),
                'block min-h-[88px] resize-y rounded-field-multi px-4 py-2.5 placeholder:text-ink-3',
                className,
            )}
            {...rest}
        />
    );
});

export default Textarea;

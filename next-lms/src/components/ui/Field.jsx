'use client';

import { createContext, useContext, useId } from 'react';
import { CircleAlert } from 'lucide-react';
import { cx } from './cx';

// Figma: Admin v2/TextField (541:19861) — label 13/20 medium, red * when
// required, 6px gap, error line with a circle-alert icon under the control.

const FieldContext = createContext(null);

/** Props a control inside <Field> should spread onto its focusable element. */
export function useFieldControl({ id, invalid, required, disabled, describedBy } = {}) {
    const field = useContext(FieldContext);
    const describedByIds = [describedBy, field?.errorId].filter(Boolean).join(' ') || undefined;
    const isInvalid = Boolean(invalid ?? field?.invalid);
    return {
        id: id ?? field?.controlId,
        labelId: field?.labelId,
        invalid: isInvalid,
        required: Boolean(required ?? field?.required),
        disabled: Boolean(disabled ?? field?.disabled),
        describedBy: describedByIds,
    };
}

export function FieldError({ id, children, className }) {
    if (!children) return null;
    return (
        <p id={id} className={cx('flex items-start gap-1.5 text-body-sm text-danger-ink', className)}>
            <CircleAlert aria-hidden="true" size={14} className="mt-[3px] shrink-0 text-danger" />
            <span>{children}</span>
        </p>
    );
}

// `textClassName` replaces the default text style (size / weight / colour)
// instead of competing with it, since cx() does not merge Tailwind classes.
export function Label({ htmlFor, id, required, children, className, textClassName = 'text-body-sm font-medium text-ink', as: Tag = 'label' }) {
    return (
        <Tag
            id={id}
            htmlFor={Tag === 'label' ? htmlFor : undefined}
            className={cx('inline-flex items-start gap-0.5', textClassName, className)}
        >
            <span>{children}</span>
            {required ? (
                <span aria-hidden="true" className="text-danger-ink">
                    *
                </span>
            ) : null}
        </Tag>
    );
}

/**
 * Label + control + inline error. The control reads ids from context, so
 * aria-describedby / aria-invalid / aria-required are wired automatically.
 *
 * <Field label="ชื่อคอร์ส" required error={errors.title}>
 *   <Input value={title} onChange={…} />
 * </Field>
 */
export default function Field({ label, required = false, disabled = false, error, id, className, children }) {
    const autoId = useId();
    const controlId = id || `field-${autoId}`;
    const labelId = `${controlId}-label`;
    const errorId = error ? `${controlId}-error` : undefined;

    const value = {
        controlId,
        labelId,
        errorId,
        invalid: Boolean(error),
        required,
        disabled,
    };

    return (
        <FieldContext.Provider value={value}>
            <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
                {label ? (
                    <Label htmlFor={controlId} id={labelId} required={required}>
                        {label}
                    </Label>
                ) : null}
                {children}
                <FieldError id={errorId}>{error}</FieldError>
            </div>
        </FieldContext.Provider>
    );
}

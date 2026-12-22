'use client';

import { forwardRef, useId, useState } from 'react';
import { cx, focusRing, touchTarget } from './cx';

/**
 * On/off switch that applies at once (Figma Admin/Toggle 154:2134):
 * 36×20 track, blue/600 when on, 16px white knob with Shadow/XS.
 *
 * Keyboard: Space toggles (handled on keyup so the browser's own button
 * activation cannot fire a second time), Enter toggles through the native click.
 */
const Switch = forwardRef(function Switch(
    { id, checked, defaultChecked = false, onCheckedChange, label, disabled = false, className, onKeyDown, onKeyUp, ...rest },
    ref,
) {
    const autoId = useId();
    const switchId = id || `switch-${autoId}`;
    const isControlled = checked !== undefined;
    const [innerChecked, setInnerChecked] = useState(defaultChecked);
    const on = isControlled ? checked : innerChecked;

    const toggle = () => {
        if (disabled) return;
        const next = !on;
        if (!isControlled) setInnerChecked(next);
        onCheckedChange?.(next);
    };

    const control = (
        <button
            ref={ref}
            id={switchId}
            type="button"
            role="switch"
            aria-checked={on}
            disabled={disabled || undefined}
            onClick={toggle}
            onKeyDown={(event) => {
                // Stop the page from scrolling on Space.
                if (event.key === ' ') event.preventDefault();
                onKeyDown?.(event);
            }}
            onKeyUp={(event) => {
                if (event.key === ' ') {
                    event.preventDefault();
                    toggle();
                }
                onKeyUp?.(event);
            }}
            className={cx(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-pill p-0.5',
                'transition-colors duration-150 ease-out motion-reduce:transition-none',
                disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
                on ? 'bg-brand ui-hover:bg-brand-strong' : 'bg-line-strong ui-hover:bg-ink-disabled',
                focusRing,
                touchTarget,
                !label && className,
            )}
            {...rest}
        >
            <span
                aria-hidden="true"
                className={cx(
                    'block size-4 rounded-pill bg-surface shadow-elev-xs',
                    'transition-transform duration-150 ease-out motion-reduce:transition-none',
                    on ? 'translate-x-4' : 'translate-x-0',
                )}
            />
        </button>
    );

    if (!label) return control;

    return (
        <span className={cx('inline-flex items-center gap-3 max-sm:min-h-11', className)}>
            {control}
            <label
                htmlFor={switchId}
                className={cx('text-body', disabled ? 'cursor-not-allowed text-ink-disabled' : 'cursor-pointer text-ink')}
            >
                {label}
            </label>
        </span>
    );
});

export default Switch;

'use client';

import { forwardRef, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { cx, devWarn } from './cx';
import { buttonClasses, ICON_PX } from './buttonStyles';
import { t } from './strings';

// Re-exported for client components that already import it from here.
export { buttonClasses };

const Button = forwardRef(function Button(
    {
        variant = 'primary',
        size = 'md',
        type = 'button',
        loading = false,
        disabled = false,
        pill = false,
        block = false,
        icon: Icon,
        leadingIcon: LeadingIcon,
        trailingIcon: TrailingIcon,
        className,
        children,
        onClick,
        ...rest
    },
    ref,
) {
    const iconOnly = Boolean(Icon) && (children === undefined || children === null || children === false);
    const hasName = Boolean(rest['aria-label'] || rest['aria-labelledby']);

    useEffect(() => {
        if (iconOnly && !hasName) {
            devWarn('Icon-only <Button> needs an aria-label (or aria-labelledby) so screen readers can name it.');
        }
    }, [iconOnly, hasName]);

    const iconPx = ICON_PX[size] || ICON_PX.md;

    const handleClick = (event) => {
        if (loading || disabled) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        onClick?.(event);
    };

    const LeadIcon = iconOnly ? Icon : LeadingIcon;

    return (
        <button
            ref={ref}
            type={type}
            disabled={disabled}
            aria-disabled={loading || undefined}
            aria-busy={loading || undefined}
            className={cx(buttonClasses({ variant, size, iconOnly, pill, block, loading }), className)}
            onClick={handleClick}
            {...rest}
        >
            {loading ? (
                <Loader2
                    aria-hidden="true"
                    size={iconPx}
                    className="shrink-0 animate-spin motion-reduce:animate-none"
                />
            ) : LeadIcon ? (
                <LeadIcon aria-hidden="true" size={iconPx} className="shrink-0" />
            ) : null}
            {!iconOnly && children}
            {!iconOnly && !loading && TrailingIcon ? (
                <TrailingIcon aria-hidden="true" size={iconPx} className="shrink-0" />
            ) : null}
            {loading ? <span className="sr-only">{t.loading}</span> : null}
        </button>
    );
});

export default Button;

// Button look, shared by <Button> and by links styled as buttons.
// No 'use client': server components (e.g. not-found.js) can call buttonClasses().
import { cx, focusRing, colorTransition, touchTarget } from './cx';

// Figma: Admin v2/Button (526:19571) and Learner/Button (151:35).
const VARIANTS = {
    primary:
        'bg-brand text-on-brand shadow-elev-xs ui-hover:bg-brand-strong',
    secondary:
        'bg-surface text-ink border border-line-strong shadow-elev-xs ui-hover:bg-hover',
    ghost:
        'bg-transparent text-ink-2 ui-hover:bg-hover ui-hover:text-ink',
    danger:
        'bg-danger text-on-brand shadow-elev-xs ui-hover:bg-danger-ink',
    link:
        'bg-transparent text-brand-strong underline underline-offset-4 decoration-1 ui-hover:text-ink',
};

// MD 40 / radius 12 and SM 32 / radius 8 from Admin v2; LG 44 from Learner/Button.
// MD grows to 44 on phones; SM keeps its look but gets a 44px touch area.
const SIZES = {
    sm: 'h-8 gap-1.5 px-3 rounded-control-sm text-body-sm font-medium',
    md: 'h-10 max-sm:h-11 gap-2 px-4 rounded-control text-body font-semibold',
    lg: 'h-11 gap-2 px-5 rounded-control text-body-lg font-medium',
};

// Figma: Admin v2/IconButton (526:19592) — 36 / 32, radius 8.
const ICON_SIZES = {
    sm: 'size-8 rounded-control-sm',
    md: 'size-9 rounded-control-sm',
    lg: 'size-11 rounded-control',
};

export const ICON_PX = { sm: 16, md: 18, lg: 18 };

/**
 * Class string for a button look, so a next/link can share it:
 * <Link className={buttonClasses({ variant: 'secondary' })} … />
 */
export function buttonClasses({ variant = 'primary', size = 'md', iconOnly = false, pill = false, block = false, loading = false } = {}) {
    const isLink = variant === 'link';
    // Icon-only secondary is the Figma "Outline" icon button: lighter border, no shadow.
    const variantClasses = iconOnly && variant === 'secondary'
        ? 'bg-surface text-ink-icon border border-line ui-hover:bg-hover ui-hover:text-ink'
        : VARIANTS[variant] || VARIANTS.primary;

    let sizeClasses;
    if (isLink) sizeClasses = 'h-auto px-0 gap-1.5 text-body font-medium';
    else if (iconOnly) sizeClasses = ICON_SIZES[size] || ICON_SIZES.md;
    else sizeClasses = SIZES[size] || SIZES.md;

    // Strip the size radius when a pill is asked for, so two radius classes never compete.
    if (pill) sizeClasses = sizeClasses.replace(/\brounded-[\w-]+/g, '').concat(' rounded-pill');
    else if (isLink) sizeClasses = `${sizeClasses} rounded-control-sm`;

    return cx(
        'relative inline-flex shrink-0 items-center justify-center whitespace-nowrap select-none',
        loading ? 'cursor-progress' : 'cursor-pointer',
        'disabled:cursor-not-allowed disabled:opacity-40',
        colorTransition,
        focusRing,
        variantClasses,
        sizeClasses,
        block && 'w-full',
        (iconOnly || size === 'sm' || isLink) && touchTarget,
    );
}

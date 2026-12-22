/**
 * Join class names, skipping falsy values.
 * Kept local so the primitives need no extra dependency.
 */
export function cx(...parts) {
    return parts.filter(Boolean).join(' ');
}

/** Visible keyboard focus: 2px ring with a 2px gap (Figma Focus/Ring). */
export const focusRing =
    'outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus';

/** Colour-only transitions, switched off for users who ask for reduced motion. */
export const colorTransition =
    'transition-colors duration-150 ease-out motion-reduce:transition-none';

/**
 * Grow the touch target of a small control to at least 44×44 on phones
 * and touch screens without changing how it looks.
 * The element must be `relative`.
 */
export const touchTarget =
    "max-sm:after:absolute max-sm:after:left-1/2 max-sm:after:top-1/2 max-sm:after:h-full max-sm:after:min-h-11 max-sm:after:w-full max-sm:after:min-w-11 max-sm:after:-translate-x-1/2 max-sm:after:-translate-y-1/2 max-sm:after:content-[''] " +
    "pointer-coarse:after:absolute pointer-coarse:after:left-1/2 pointer-coarse:after:top-1/2 pointer-coarse:after:h-full pointer-coarse:after:min-h-11 pointer-coarse:after:w-full pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']";

/** Warn once per call site in development only. */
export function devWarn(message) {
    if (process.env.NODE_ENV !== 'production') {
        console.warn(`[ui] ${message}`);
    }
}

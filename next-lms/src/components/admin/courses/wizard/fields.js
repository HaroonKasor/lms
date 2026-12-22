// DOM ids for wizard fields, so an error can scroll to and focus its control.
export const fieldId = (key) => `cw-${String(key).replace(/[^a-zA-Z0-9]+/g, '-')}`;
export const sectionId = (section) => `cw-section-${section}`;

/** Scroll to the first field with an error and focus it (after the step has rendered). */
export function focusField(key) {
    if (typeof document === 'undefined') return;
    requestAnimationFrame(() => {
        const el = document.getElementById(fieldId(key)) || document.getElementById(`${fieldId(key)}-group`);
        if (!el) return;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const focusable = el.matches('input,button,textarea,[tabindex]') ? el : el.querySelector('input,button,textarea,[tabindex]');
        focusable?.focus({ preventScroll: true });
    });
}

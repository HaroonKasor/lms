'use client';

import { useEffect } from 'react';
import { SPLASH_ID, SPLASH_MAX_MS } from './splashGate';

/**
 * Ends the splash: when its CSS sequence finishes, or at once on any click,
 * tap or key press (skip). The CSS also hides it at the end on its own, so a
 * failed bundle never leaves the page covered. Focus is never moved or
 * trapped: the page underneath keeps the keyboard. If the page was slow to
 * become interactive (a busy main thread can hold the CSS clock), it is
 * faded out as soon as the time budget from the inline script has passed.
 */
export default function SplashSkip() {
    useEffect(() => {
        const el = document.getElementById(SPLASH_ID);
        if (!el || el.hidden) return undefined;
        const finish = () => {
            el.hidden = true;
            cleanup();
        };
        const skip = () => {
            el.classList.add('is-skipping');
            window.setTimeout(finish, 160);
        };
        const onEnd = (event) => {
            if (event.target === el && event.animationName === 'gsu-splash-out') finish();
        };
        function cleanup() {
            window.clearTimeout(budget);
            el.removeEventListener('animationend', onEnd);
            window.removeEventListener('pointerdown', skip, true);
            window.removeEventListener('keydown', skip, true);
        }
        const started = Number(el.dataset.start);
        const left = Number.isFinite(started) ? SPLASH_MAX_MS - (performance.now() - started) : SPLASH_MAX_MS;
        const budget = window.setTimeout(skip, Math.max(0, left));
        el.addEventListener('animationend', onEnd);
        window.addEventListener('pointerdown', skip, true);
        window.addEventListener('keydown', skip, true);
        return cleanup;
    }, []);
    return null;
}

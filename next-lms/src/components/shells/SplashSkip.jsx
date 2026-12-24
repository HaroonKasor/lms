'use client';

import { useEffect } from 'react';
import { SPLASH_END_ANIMATION, SPLASH_ID, SPLASH_MAX_MS, SPLASH_PENDING_CLASS } from './splashGate';

/**
 * Ends the splash: when its CSS sequence finishes, or at once on any click,
 * tap or key press (skip). The inline script in splashGate.js does the same
 * before React hydrates; this is the same behaviour for the hydrated page and
 * both are idempotent. The CSS ends the overlay by itself (opacity fades to 0
 * on the compositor, then it turns `visibility: hidden`), so nothing here is
 * needed to make the page visible. Skip never restarts from opacity 1: it
 * freezes the current opacity and fades from there. Focus is never moved or
 * trapped: the page underneath keeps the keyboard.
 */
export default function SplashSkip() {
    useEffect(() => {
        const el = document.getElementById(SPLASH_ID);
        if (!el || el.hidden) return undefined;
        let done = false;
        let timer;
        const finish = () => {
            if (done) return;
            done = true;
            el.hidden = true;
            document.documentElement.classList.remove(SPLASH_PENDING_CLASS);
            cleanup();
        };
        const skip = () => {
            if (done) return;
            window.removeEventListener('pointerdown', skip, true);
            window.removeEventListener('keydown', skip, true);
            let opacity = parseFloat(window.getComputedStyle(el).opacity);
            if (!(opacity >= 0)) opacity = 1;
            el.classList.add('is-skipping');
            el.style.opacity = String(opacity);
            if (opacity <= 0.01) {
                finish();
                return;
            }
            void el.offsetWidth;
            el.style.opacity = '0';
            timer = window.setTimeout(finish, 160);
        };
        const onEnd = (event) => {
            if (event.target === el && event.animationName === SPLASH_END_ANIMATION) finish();
        };
        function cleanup() {
            window.clearTimeout(timer);
            window.clearTimeout(budget);
            el.removeEventListener('animationend', onEnd);
            window.removeEventListener('pointerdown', skip, true);
            window.removeEventListener('keydown', skip, true);
        }
        // Last resort only (see SPLASH_MAX_MS): fades out from the current opacity.
        const budget = window.setTimeout(skip, SPLASH_MAX_MS);
        el.addEventListener('animationend', onEnd);
        window.addEventListener('pointerdown', skip, true);
        window.addEventListener('keydown', skip, true);
        return cleanup;
    }, []);
    return null;
}

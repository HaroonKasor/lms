'use client';

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

// Shared plumbing for Modal, Drawer, Menu and Tooltip.

const FOCUSABLE = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    '[contenteditable="true"]',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

export function getFocusable(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
        (el) => !el.hasAttribute('inert') && !el.closest('[hidden]') && el.getAttribute('aria-hidden') !== 'true',
    );
}

const noopSubscribe = () => () => {};

/** True after hydration; false during SSR (no window). */
export function useIsClient() {
    return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * One shared container at the end of <body>. It uses `display: contents`
 * so it draws no box: the legacy global rule `body > div { width: 100% }`
 * (unlayered, so it beats Tailwind utilities) would otherwise stretch every
 * portalled popover to the full page width.
 */
function getPortalRoot() {
    let root = document.getElementById('gsu-portal-root');
    if (!root) {
        root = document.createElement('div');
        root.id = 'gsu-portal-root';
        root.style.display = 'contents';
        document.body.appendChild(root);
    }
    return root;
}

/** Render children into the shared portal root once on the client. */
export function Portal({ children }) {
    const isClient = useIsClient();
    if (!isClient) return null;
    return createPortal(children, getPortalRoot());
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

let lockCount = 0;
let saved = null;

/** Lock page scroll while any overlay that asks for it is open (stack-safe). */
export function useScrollLock(active) {
    useIsoLayoutEffect(() => {
        if (!active) return undefined;
        const html = document.documentElement;
        if (lockCount === 0) {
            saved = { html: html.style.overflow, body: document.body.style.overflow };
            html.style.overflow = 'hidden';
            document.body.style.overflow = 'hidden';
        }
        lockCount += 1;
        return () => {
            lockCount -= 1;
            if (lockCount === 0 && saved) {
                html.style.overflow = saved.html;
                document.body.style.overflow = saved.body;
                saved = null;
            }
        };
    }, [active]);
}

/**
 * Keep Tab / Shift+Tab inside `containerRef` while mounted, move focus in on
 * mount and give it back to whatever had it before when unmounted.
 */
export function useFocusTrap(containerRef, { initialFocusRef, returnFocus = true } = {}) {
    const openerRef = useRef(null);

    useIsoLayoutEffect(() => {
        const container = containerRef.current;
        if (!container) return undefined;
        openerRef.current = document.activeElement;

        const target = initialFocusRef?.current || getFocusable(container)[0] || container;
        target.focus({ preventScroll: true });

        const onKeyDown = (event) => {
            if (event.key !== 'Tab') return;
            const items = getFocusable(container);
            if (items.length === 0) {
                event.preventDefault();
                container.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (event.shiftKey && (active === first || !container.contains(active))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (active === last || !container.contains(active))) {
                event.preventDefault();
                first.focus();
            }
        };

        // Pull focus back if something outside (not another overlay) grabs it.
        const onFocusIn = (event) => {
            const t = event.target;
            if (container.contains(t)) return;
            if (t instanceof Element && t.closest('[data-overlay-root]')) return;
            const items = getFocusable(container);
            (items[0] || container).focus({ preventScroll: true });
        };

        container.addEventListener('keydown', onKeyDown);
        document.addEventListener('focusin', onFocusIn);
        return () => {
            container.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('focusin', onFocusIn);
            const opener = openerRef.current;
            if (returnFocus && opener && typeof opener.focus === 'function' && document.contains(opener)) {
                opener.focus({ preventScroll: true });
            }
        };
        // Runs once per mount: the overlay panel mounts when it opens.
    }, []);
}

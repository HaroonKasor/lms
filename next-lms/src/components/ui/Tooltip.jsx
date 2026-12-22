'use client';

import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx } from './cx';
import { Portal } from './overlay';

/**
 * Short hint on mouse hover or keyboard focus; Esc hides it.
 * Rules: never the only place information lives (the trigger must already
 * be named, e.g. an icon button's aria-label), and it does not open on touch,
 * so never rely on it for touch-only actions.
 *
 * `block` makes the wrapper fill its row (full-width triggers such as list rows).
 *
 * <Tooltip content="ส่งออกเป็น CSV"><Button icon={Download} aria-label="ส่งออก" /></Tooltip>
 */
const OPEN_DELAY = 300;

const GAP = 8;
const EDGE = 8;

export default function Tooltip({ content, placement = 'top', block = false, children }) {
    const id = useId();
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const tipRef = useRef(null);
    const timer = useRef(null);

    const show = (immediate) => {
        clearTimeout(timer.current);
        if (immediate) setOpen(true);
        else timer.current = setTimeout(() => setOpen(true), OPEN_DELAY);
    };
    const hide = () => {
        clearTimeout(timer.current);
        setOpen(false);
    };

    useEffect(() => () => clearTimeout(timer.current), []);

    // Measure before paint and keep the bubble inside the viewport.
    // Written straight to the node: a position is not React state.
    const place = useCallback(() => {
        if (!triggerRef.current || !tipRef.current) return;
        const r = triggerRef.current.getBoundingClientRect();
        const tip = tipRef.current.getBoundingClientRect();
        let top = placement === 'bottom' ? r.bottom + GAP : r.top - tip.height - GAP;
        if (top < EDGE) top = r.bottom + GAP;
        if (top + tip.height > window.innerHeight - EDGE) top = r.top - tip.height - GAP;
        let left = r.left + r.width / 2 - tip.width / 2;
        left = Math.min(Math.max(left, EDGE), window.innerWidth - tip.width - EDGE);
        tipRef.current.style.top = `${top}px`;
        tipRef.current.style.left = `${left}px`;
    }, [placement]);

    // Esc hides; the bubble follows its trigger while the page scrolls.
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => {
            if (event.key === 'Escape') hide();
        };
        document.addEventListener('keydown', onKey);
        window.addEventListener('scroll', place, true);
        return () => {
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, place]);

    useLayoutEffect(() => {
        if (open) place();
    }, [open, place, content]);

    if (!isValidElement(children)) return children;

    // The bubble describes the focusable child; events are read on a wrapper
    // so the child's own ref and handlers stay untouched.
    const trigger = cloneElement(children, {
        'aria-describedby': cx(children.props['aria-describedby'], open ? id : null) || undefined,
    });

    return (
        <>
            <span
                ref={triggerRef}
                className={block ? 'flex w-full min-w-0' : 'inline-flex max-w-full'}
                onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse') show(false);
                }}
                onPointerLeave={hide}
                onFocus={(event) => {
                    // Keyboard focus only, so a tap on a touch screen does not open it.
                    if (event.target.matches?.(':focus-visible')) show(true);
                }}
                onBlur={hide}
            >
                {trigger}
            </span>
            {open ? (
                <Portal>
                    <div
                        ref={tipRef}
                        id={id}
                        role="tooltip"
                        data-overlay-root=""
                        style={{ top: -9999, left: -9999 }}
                        className="pointer-events-none fixed z-[80] max-w-tooltip rounded-control-sm bg-inverse px-2.5 py-1.5 text-caption font-medium text-on-inverse shadow-elev-md animate-overlay-in motion-reduce:animate-none"
                    >
                        {content}
                    </div>
                </Portal>
            ) : null}
        </>
    );
}

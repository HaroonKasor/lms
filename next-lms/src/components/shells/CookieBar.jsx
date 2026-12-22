'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { buttonClasses, cx } from '@/components/ui';
import { s } from './strings';

/** True only while the bar is really on screen (not display:none, not visibility:hidden, not inside a hidden parent). */
export function isBarVisible(bar) {
    if (!bar.isConnected || bar.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(bar);
    return style.display !== 'none' && style.visibility !== 'hidden';
}

/**
 * While the bar is visible, publish its height so the page can end above it (globals.css).
 * A hidden bar reserves nothing: it measures at top 0, which would otherwise read as a full-screen bar.
 */
function useReserveSpace(ref) {
    useEffect(() => {
        const bar = ref.current;
        if (!bar) return undefined;
        const root = document.documentElement;
        const clear = () => {
            root.removeAttribute('data-cookie-bar');
            root.style.setProperty('--cookie-bar-space', '0px');
        };
        const measure = () => {
            if (!isBarVisible(bar)) {
                clear();
                return;
            }
            const top = bar.getBoundingClientRect().top;
            // From the bar's top edge to the viewport bottom, plus an 8px gap.
            root.setAttribute('data-cookie-bar', '');
            root.style.setProperty('--cookie-bar-space', `${Math.max(0, Math.ceil(window.innerHeight - top + 8))}px`);
        };
        measure();
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
        observer?.observe(bar);
        window.addEventListener('resize', measure);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
            root.removeAttribute('data-cookie-bar');
            root.style.removeProperty('--cookie-bar-space');
        };
    }, [ref]);
}

/**
 * Cookie consent bar, presentation only (Figma Learner/CookieBanner 250:7768,
 * B12.1 455:14133). "ปฏิเสธที่ไม่จำเป็น" and "ยอมรับทั้งหมด" share the same
 * variant and width on purpose (no dark pattern). Consent storage and the
 * settings dialog live in CookieConsent.jsx (phase 1f).
 *
 * It never covers the page: the body gets bottom room equal to the bar while
 * it is open, and on phones the bar is compact (message + ตั้งค่า on one row,
 * the two equal choices side by side) instead of three stacked buttons.
 */
export default function CookieBar({ onSettings, onReject, onAccept, policyHref = '/privacy#cookies', className }) {
    const ref = useRef(null);
    useReserveSpace(ref);
    const choice = cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'max-sm:h-11 max-sm:px-3 max-sm:text-body sm:w-[200px]');
    return (
        <section
            ref={ref}
            aria-label={s.cookieBar}
            className={cx(
                'fixed inset-x-3 bottom-3 z-50 mx-auto grid max-w-[1392px] grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-panel border border-line bg-surface px-4 py-3 shadow-elev-md sm:inset-x-6 sm:bottom-6 sm:gap-4 sm:px-5 sm:py-4 lg:flex lg:items-center lg:gap-6 lg:px-6',
                className,
            )}
        >
            <p className="m-0 min-w-0 text-body-sm text-ink sm:text-body lg:flex-1">
                {s.cookieMessage}{' '}
                <Link href={policyHref} className="font-medium text-brand-strong underline underline-offset-2 hover:text-ink">
                    {s.cookiePolicy}
                </Link>
            </p>
            <button type="button" onClick={onSettings} className={cx(buttonClasses({ variant: 'ghost', size: 'lg', pill: true }), 'text-brand-strong max-sm:-mr-1 max-sm:-mt-1 max-sm:h-9 max-sm:px-3 max-sm:text-body')}>
                {s.cookieSettingsShort}
            </button>
            {/* Phones: the two equal choices side by side, full width. */}
            <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex sm:justify-end sm:gap-3">
                <button type="button" onClick={onReject} className={choice}>
                    {s.cookieReject}
                </button>
                <button type="button" onClick={onAccept} className={choice}>
                    {s.cookieAccept}
                </button>
            </div>
        </section>
    );
}

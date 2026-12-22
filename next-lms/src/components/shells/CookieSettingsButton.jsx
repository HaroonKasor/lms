'use client';

import { cx } from '@/components/ui';
import { buttonClasses } from '@/components/ui/buttonStyles';
import { COOKIE_SETTINGS_EVENT } from './cookieConsentStore';

/** Opens the cookie settings dialog from anywhere (e.g. the privacy page). */
export default function CookieSettingsButton({ children, className }) {
    return (
        <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(COOKIE_SETTINGS_EVENT))}
            className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'border-line shadow-none', className)}
        >
            {children}
        </button>
    );
}

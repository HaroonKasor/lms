'use client';

import PublicShell from '@/components/shells/PublicShell';

// The footer "ตั้งค่าคุกกี้" opens the site-wide CookieConsent dialog
// (shells/CookieConsent.jsx, mounted in app/layout.js); it listens to this event.
const openCookieSettings = () => window.dispatchEvent(new Event('open-cookie-settings'));

/** PublicShell for the landing, with the footer cookie button wired. */
export default function LandingShell({ user, children }) {
    return (
        <PublicShell user={user} activeHref="/" onCookieSettings={openCookieSettings}>
            {children}
        </PublicShell>
    );
}

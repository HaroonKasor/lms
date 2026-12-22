'use client';

import LearnerShell from '@/components/shells/LearnerShell';
import PublicShell from '@/components/shells/PublicShell';

// Until the new cookie settings UI lands (phase 1f) the footer button opens the
// existing global consent banner through the event it listens to.
const openCookieSettings = () => window.dispatchEvent(new Event('open-cookie-settings'));

/**
 * Signed-in visitors get the learner header (B1.1 is drawn in it), everyone
 * else the public one (B10.x). `user` comes from the server session; it only
 * changes the header, never what the page may show.
 */
export default function CatalogShell({ user, activeHref, children }) {
    if (user) {
        return (
            <LearnerShell user={user} activeHref={activeHref}>
                {children}
            </LearnerShell>
        );
    }
    return (
        <PublicShell activeHref={activeHref} onCookieSettings={openCookieSettings}>
            {children}
        </PublicShell>
    );
}

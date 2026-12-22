'use client';

import LearnerShell from '@/components/shells/LearnerShell';
import SessionExpiredHost from '@/components/auth/SessionExpiredHost';

/**
 * Learner header + bell count for /dashboard and /my-courses. `user` and
 * `unreadCount` come from the server render. SessionExpiredHost turns a 401
 * from any apiFetch call on the page into the B7.7 sign-in dialog.
 */
export default function LearnerPageShell({ user, unreadCount = 0, activeHref, children }) {
    return (
        <LearnerShell user={user} unreadCount={unreadCount} activeHref={activeHref}>
            {children}
            <SessionExpiredHost />
        </LearnerShell>
    );
}

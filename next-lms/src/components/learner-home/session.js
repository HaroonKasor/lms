// Server-only: the signed-in learner for /dashboard and /my-courses.
// Never import this file from a client component.
//
// The proxy already sends anonymous visitors to /login, but it only checks
// the token's signature. This re-checks the session against the database
// (user active, tokenVersion) and redirects to /login?next=… when it fails,
// so a revoked session never renders the page.
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getCookieStoreSession } from '@/lib/server/auth';
import { getUserDisplayName } from '@/lib/server/enterprise-context';
import { GET as getNotificationsRoute } from '@/app/api/notifications/route';
import { cookieHeader, internalRequest, readJson } from '@/components/my-courses/data';

/** Only same-site paths survive as `next` (never "//host" or a scheme). */
export function loginPath(nextPath) {
    const safe = typeof nextPath === 'string' && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.includes('\\') ? nextPath : '/dashboard';
    return `/login?next=${encodeURIComponent(safe)}`;
}

/**
 * { session, viewer } for the signed-in user, or a redirect to the login
 * page. `viewer` carries only what the shell and greeting show.
 */
export const requireLearner = cache(async (nextPath) => {
    const session = await getCookieStoreSession(await cookies());
    if (!session?.uid) redirect(loginPath(nextPath));
    const user = await prisma.user.findUnique({
        where: { id: session.uid },
        // email: the viewer's own, for the account menu header (B9.1).
        select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    if (!user) redirect(loginPath(nextPath));
    const fullName = getUserDisplayName(user) || user.username || '';
    return {
        session,
        viewer: {
            id: Number(user.id),
            username: user.username || '',
            fullName,
            firstName: String(user.profile?.firstName || '').trim() || fullName,
            role: session.role,
            avatar: user.profile?.avatarUrl || null,
            email: user.email || '',
        },
    };
});

/** Unread notification count for the bell (GET /api/notifications). 0 when it fails. */
export async function loadUnreadCount() {
    try {
        const response = await getNotificationsRoute(internalRequest('/api/notifications?limit=1&status=UNREAD', await cookieHeader()));
        if (!response.ok) return 0;
        const body = await readJson(response);
        const count = Number(body?.unreadCount);
        return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    } catch (error) {
        console.error('[learner] unread count failed', { name: error?.name, code: error?.code });
        return 0;
    }
}

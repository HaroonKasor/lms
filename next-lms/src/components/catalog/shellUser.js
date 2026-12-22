// Server-only: who is signed in, for picking LearnerShell vs PublicShell.
// The session is the HttpOnly cookie, verified by getCookieStoreSession
// (lib/server/auth.js). Only the fields the shell's account menu shows are
// read. This decides layout only; it is never an access check — both pages
// are public.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getCookieStoreSession } from '@/lib/server/auth';
import { getUserDisplayName } from '@/lib/server/enterprise-context';

export async function getShellUser() {
    try {
        const session = await getCookieStoreSession(await cookies());
        if (!session?.uid) return null;
        const user = await prisma.user.findUnique({
            where: { id: session.uid },
            // email: the viewer's own, for the account menu header (B9.1).
            select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true, avatarUrl: true } } },
        });
        if (!user) return null;
        return {
            id: Number(user.id),
            username: user.username || '',
            fullName: getUserDisplayName(user) || user.username || '',
            role: session.role,
            avatar: user.profile?.avatarUrl || null,
            email: user.email || '',
        };
    } catch (error) {
        // A broken or expired cookie, or the DB being down, falls back to the
        // public header; the catalogue itself reports its own errors.
        console.error('[catalog] session lookup failed', { name: error?.name, code: error?.code });
        return null;
    }
}

/**
 * Learner-only pages: the signed-in user, or a redirect to /login with this
 * page as `next`. `nextPath` is a fixed same-site path from the page itself.
 * The API calls on the page check the session again; this only avoids
 * showing an empty learner page to a visitor.
 */
export async function requireLearner(nextPath) {
    const user = await getShellUser();
    if (!user) redirect(`/login?${new URLSearchParams({ next: nextPath })}`);
    return user;
}

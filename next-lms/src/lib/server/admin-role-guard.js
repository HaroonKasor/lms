import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCookieStoreSession } from '@/lib/server/auth';
import { shadowPageDecision } from '@/lib/rbac/shadow-server';

function buildLoginUrl(nextPath = '/admin-dashboard') {
    const safeNext = String(nextPath || '/admin-dashboard');
    return `/login?next=${encodeURIComponent(safeNext)}`;
}

export async function requireAdminOnlyAccess(options = {}) {
    const nextPath = String(options?.nextPath || '/admin-dashboard');
    const cookieStore = await cookies();
    const session = await getCookieStoreSession(cookieStore);

    // RBAC shadow mode (RBAC_SHADOW=1 only): log-only comparison.
    shadowPageDecision({ path: nextPath, user: session ? { uid: session.uid, organizationId: session.organizationId, role: session.role } : null, legacyAllowed: Boolean(session?.isAdmin) });

    if (!session) {
        redirect(buildLoginUrl(nextPath));
    }

    if (!session?.isAdmin) {
        redirect('/dashboard');
    }

    return session;
}

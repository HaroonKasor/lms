// Server-only: the signed-in staff user for an admin page, or a redirect.
// The admin-dashboard layout and the proxy already gate these routes; this
// re-checks the session so a page never renders its shell for the wrong
// person, and returns only what the shell shows (name, role, avatar).
// UX only: every API call is authorised again on the server.
import { redirect } from 'next/navigation';
import { getShellUser } from '@/components/catalog/shellUser';
import { shadowPageDecision } from '@/lib/rbac/shadow-server';

export const STAFF_ROLES = ['admin', 'instructor'];

/**
 * @param {string} nextPath  fixed same-site path of the page (for /login?next=)
 * @param {string[]} [roles] lower-case session roles allowed on the page
 */
export async function requireStaff(nextPath, roles = STAFF_ROLES) {
    const user = await getShellUser();
    if (!user) {
        shadowPageDecision({ path: nextPath, user: null, legacyAllowed: false }); // RBAC_SHADOW=1 only, log-only
        redirect(`/login?${new URLSearchParams({ next: nextPath })}`);
    }
    const role = String(user.role || '').toLowerCase();
    shadowPageDecision({ path: nextPath, user: { uid: user.id, role }, legacyAllowed: roles.includes(role) });
    if (!roles.includes(role)) redirect('/dashboard');
    return user;
}

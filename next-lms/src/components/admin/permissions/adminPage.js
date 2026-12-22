// Server-only: the signed-in user for an ADMIN-only page.
// - not signed in → /login?next=<page>
// - signed in, admin → { user, allowed: true }
// - signed in, other role → { user, allowed: false }; the page renders the
//   403 screen in the admin shell (Figma I2) instead of a silent redirect.
// UX only: every API these pages call is admin-only on the server.
import { redirect } from 'next/navigation';
import { getShellUser } from '@/components/catalog/shellUser';
import { shadowPageDecision } from '@/lib/rbac/shadow-server';

export async function requireAdminPage(nextPath) {
    const user = await getShellUser();
    if (!user) {
        shadowPageDecision({ path: nextPath, user: null, legacyAllowed: false }); // RBAC_SHADOW=1 only, log-only
        redirect(`/login?${new URLSearchParams({ next: nextPath })}`);
    }
    const role = String(user.role || '').toLowerCase();
    shadowPageDecision({ path: nextPath, user: { uid: user.id, role }, legacyAllowed: role === 'admin' });
    return { user, allowed: role === 'admin' };
}

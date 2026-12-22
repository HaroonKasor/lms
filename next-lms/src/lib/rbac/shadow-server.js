// Server-side shadow hooks (RBAC phase 1c): like ./shadow, but for a signed-in
// user the comparison uses the user's real permission set (baseline + group
// grants, ./load). The database read happens only when RBAC_SHADOW=1, and runs
// after the guard has answered (fire-and-forget), so it never delays or
// changes a response. Not edge-safe (database): never import from src/proxy.js.
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { loadPermissions } from './load';
import { rbacShadowEnabled, shadowCompare } from './shadow';

function requestPath(request) {
    try { return request?.nextUrl?.pathname || new URL(request?.url).pathname; } catch { return null; }
}

async function compareWithGrants({ layer, path, method, user, legacyAllowed }) {
    if (!user?.uid) return shadowCompare({ layer, path, method, role: null, legacyAllowed });
    const organizationId = user.organizationId || await ensureDefaultOrganization();
    const { permissions } = await loadPermissions({ userId: user.uid, organizationId, role: user.role });
    return shadowCompare({ layer, path, method, role: user.role, legacyAllowed, permissions });
}

/**
 * requireSession hook. `session` is the request session or null.
 * Returns the comparison promise (tests await it; callers do not).
 */
export function shadowSessionDecision(request, session, legacyAllowed) {
    if (!rbacShadowEnabled()) return null;
    const path = requestPath(request);
    if (!path) return null;
    return compareWithGrants({ layer: 'session', path, method: request?.method, user: session ? { uid: session.uid, organizationId: session.organizationId, role: session.role } : null, legacyAllowed })
        .catch(() => null);
}

/** Page guard hook (requireStaff / requireAdminPage / requireAdminOnlyAccess). */
export function shadowPageDecision({ path, user, legacyAllowed }) {
    if (!rbacShadowEnabled()) return null;
    return compareWithGrants({ layer: 'page-guard', path, method: 'GET', user, legacyAllowed }).catch(() => null);
}

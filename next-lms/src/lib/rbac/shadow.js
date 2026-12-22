// RBAC shadow mode (docs/specs/rbac.md §9 step 3). With RBAC_SHADOW=1 the
// central guards also ask can() (through the route and page catalogues) and
// LOG any disagreement; the request is always decided by the existing code.
// Off by default. Pure and edge-safe: used by src/proxy.js. Server guards use
// ./shadow-server, which adds the user's group grants from the database.
//
// Logged fields: layer, route/page PATTERN (never the raw path: no ids),
// method, built-in role, whether group grants were included, the two
// decisions, kind. No user id, email, IP or token (OWASP: log for detection,
// without sensitive data). Each distinct mismatch is logged at most once per
// 10 minutes per process.
import { predictHandler, predictProxy, routeEntry } from './routes';
import { pageEntry, predictPageGuard, predictPageProxy } from './pages';
import { builtInRole } from './catalogue';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_KEYS = 1000;
const lastLogged = new Map();

export function rbacShadowEnabled() {
    return process.env.RBAC_SHADOW === '1';
}

/** A path with its id-like segments masked, for paths no catalogue knows. */
function maskedPath(path) {
    return String(path || '').split('/').slice(0, 6).map((part) => (/\d/.test(part) || part.length > 40 ? ':x' : part)).join('/');
}

function predict(layer, path, verb, roleName, permissions) {
    if (layer === 'page-proxy' || layer === 'page-guard') {
        const entry = pageEntry(path);
        const decision = !entry ? 'deny' : layer === 'page-proxy' ? predictPageProxy(entry, roleName, permissions) : predictPageGuard(entry, roleName, permissions);
        return { entry, decision };
    }
    const entry = routeEntry(path, verb);
    const decision = !entry ? 'deny' : layer === 'proxy' ? predictProxy(entry, path, roleName, { permissions }) : predictHandler(entry, verb, roleName, { permissions });
    return { entry, decision };
}

/**
 * Compare one guard decision with can(). layer:
 *   'proxy'      — src/proxy.js API gate; both directions are mismatches;
 *   'session'    — requireSession; a legacy ALLOW there is not final (in-handler
 *                  checks may follow), so only "can() would allow what today
 *                  denies" is reported;
 *   'page-proxy' — src/proxy.js admin page gate; both directions;
 *   'page-guard' — requireStaff / requireAdminPage / requireAdminOnlyAccess; both directions.
 * `permissions` (optional) is the user's loaded permission set (baseline +
 * groups); without it the built-in baseline is used.
 * Returns the mismatch found (for tests) or null.
 */
export function shadowCompare({ layer, path, method, role, legacyAllowed, permissions }) {
    if (!rbacShadowEnabled()) return null;
    try {
        const verb = String(method || 'GET').toUpperCase();
        const roleName = role ? builtInRole(role) : null;
        const { entry, decision } = predict(layer, path, verb, roleName, permissions);
        if (decision === 'skip') return null;
        const rbacAllowed = decision === 'allow';
        if (rbacAllowed === Boolean(legacyAllowed)) return null;
        if (layer === 'session' && !rbacAllowed) return null;
        const mismatch = {
            layer,
            route: entry ? entry.p : `unmapped ${maskedPath(path)}`,
            method: verb,
            role: roleName || 'anonymous',
            groups: Boolean(permissions),
            legacy: legacyAllowed ? 'allow' : 'deny',
            rbac: rbacAllowed ? 'allow' : 'deny',
            kind: rbacAllowed ? 'rbac-wider' : 'rbac-narrower',
        };
        const key = `${mismatch.layer}|${mismatch.route}|${mismatch.method}|${mismatch.role}|${mismatch.groups}|${mismatch.kind}`;
        const now = Date.now();
        if ((lastLogged.get(key) || 0) > now - WINDOW_MS) return mismatch;
        if (lastLogged.size >= MAX_KEYS) lastLogged.clear();
        lastLogged.set(key, now);
        console.warn('[rbac-shadow] mismatch', mismatch);
        return mismatch;
    } catch {
        return null; // shadow mode must never affect a request
    }
}

/** Test helper: forget the rate-limit window. */
export function resetShadowLog() {
    lastLogged.clear();
}

// Helpers for the RBAC golden matrix and the route inventory (test support;
// never imported by application code).
import fs from 'fs';
import path from 'path';

export const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
export const ACTORS = ['anonymous', 'learner', 'pendingLearner', 'instructorOwner', 'otherInstructor', 'admin'];
const API_ROOT = path.join(process.cwd(), 'src', 'app', 'api');

/** Every API route as its URL pattern, e.g. "/api/admin/books/[id]". Sorted. */
export function listApiRoutes(root = API_ROOT) {
    const out = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name === 'route.js') out.push(`/api${path.relative(root, dir).split(path.sep).map((part) => `/${part}`).join('')}`.replace(/\/$/, ''));
        }
    };
    walk(root);
    return out.sort();
}

/** The HTTP handlers a route file exports, read from its source. */
export function exportedMethods(route, root = API_ROOT) {
    const file = path.join(root, ...route.replace(/^\/api\/?/, '').split('/').filter(Boolean), 'route.js');
    const source = fs.readFileSync(file, 'utf8');
    return HTTP_METHODS.filter((method) => new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b|export\\s+const\\s+${method}\\b|export\\s*\\{[^}]*\\b${method}\\b[^}]*\\}`).test(source));
}

/** A concrete URL for a pattern: [id] → 1, [...slug] → x. */
export function samplePath(route) {
    return route.replace(/\[\.\.\.[^\]]+\]/g, 'x').replace(/\[[^\]]+\]/g, '1');
}

export function sampleParams(route) {
    const params = {};
    for (const match of route.matchAll(/\[(\.\.\.)?([^\]]+)\]/g)) params[match[2]] = match[1] ? ['x'] : '1';
    return params;
}

/** Differences between two matrices, as readable lines (empty = identical). */
export function compareToGolden(golden, current) {
    const lines = [];
    const routes = new Set([...Object.keys(golden), ...Object.keys(current)]);
    for (const route of [...routes].sort()) {
        const a = golden[route]; const b = current[route];
        if (!a) { lines.push(`+ ${route} (new route: regenerate the golden matrix on purpose)`); continue; }
        if (!b) { lines.push(`- ${route} (route removed)`); continue; }
        for (const method of new Set([...Object.keys(a), ...Object.keys(b)])) {
            if (!a[method] || !b[method]) { lines.push(`${route} ${method}: ${a[method] ? 'removed' : 'added'}`); continue; }
            for (const layer of ['proxy', 'handler']) {
                for (const actor of ACTORS) {
                    if (a[method][layer]?.[actor] !== b[method][layer]?.[actor]) lines.push(`${route} ${method} ${layer} ${actor}: ${a[method][layer]?.[actor]} → ${b[method][layer]?.[actor]}`);
                }
            }
        }
    }
    return lines;
}

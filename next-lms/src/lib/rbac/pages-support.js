// Test support for the admin-page golden baseline (never imported by app code).
// Admin pages are server components (cookies(), redirect()), so their guards
// are read from source: the guard calls in page.js and in every layout.js
// between it and /admin-dashboard, applied outermost first.
import fs from 'fs';
import path from 'path';

const APP_ROOT = path.join(process.cwd(), 'src', 'app');
const PAGES_ROOT = path.join(APP_ROOT, 'admin-dashboard');

/** Every admin page as its URL pattern ("/admin-dashboard/learn/course/[id]/rounds"). Route groups are dropped. */
export function listAdminPages(root = PAGES_ROOT) {
    const out = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name === 'page.js') out.push(dir);
        }
    };
    walk(root);
    return out.map((dir) => ({ dir, page: `/${path.relative(APP_ROOT, dir).split(path.sep).filter((part) => !/^\(.*\)$/.test(part)).join('/')}` })).sort((a, b) => a.page.localeCompare(b.page));
}

const GUARD = /(requireStaff|requireAdminPage|requireAdminOnlyAccess)\s*\(([^)]*)\)/g;

/** The guards protecting a page directory, outermost layout first. */
export function guardsFor(dir) {
    const chain = [];
    for (let current = dir; current.startsWith(PAGES_ROOT); current = path.dirname(current)) {
        chain.unshift(current);
        if (current === PAGES_ROOT) break;
    }
    const guards = [];
    for (const folder of chain) {
        for (const file of ['layout.js', ...(folder === dir ? ['page.js'] : [])]) {
            const full = path.join(folder, file);
            if (!fs.existsSync(full)) continue;
            for (const match of fs.readFileSync(full, 'utf8').matchAll(GUARD)) {
                const roles = match[1] === 'requireStaff' ? (/\[([^\]]*)\]/.exec(match[2])?.[1].match(/'([^']+)'/g)?.map((x) => x.slice(1, -1)) || ['admin', 'instructor']) : ['admin'];
                guards.push({ kind: match[1], roles, file: path.relative(APP_ROOT, full).split(path.sep).join('/') });
            }
        }
    }
    return guards;
}

/**
 * Today's page-guard decision for a built-in role (null = anonymous):
 * 'allow' | 'login' | 'redirect' (to /dashboard) | 'forbidden' (403 screen) | 'unguarded'.
 */
export function guardDecision(guards, role) {
    if (!guards.length) return 'unguarded';
    for (const guard of guards) {
        if (!role) return 'login';
        if (guard.roles.includes(role)) continue;
        return guard.kind === 'requireAdminPage' ? 'forbidden' : 'redirect';
    }
    return 'allow';
}

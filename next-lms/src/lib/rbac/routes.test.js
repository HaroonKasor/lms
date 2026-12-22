/** @jest-environment node */
// RBAC phase 1a:
//  1. Route inventory, deny by default (OWASP Authorization Cheat Sheet: deny
//     by default; unit/integration tests for authorization logic): every API
//     route and method maps to a catalogue module or an explicit tag.
//  2. can() + the catalogue reproduce the golden matrix for the three built-in
//     roles with no groups, at both layers (proxy and handler).
import fs from 'fs';
import path from 'path';
import { ACTORS, exportedMethods, listApiRoutes } from './golden-support';
import { predictHandler, predictProxy, ROUTE_CATALOGUE, routeEntry } from './routes';
import { MODULES } from './catalogue';

const ROLE_OF = { anonymous: null, learner: 'learner', pendingLearner: 'learner', instructorOwner: 'instructor', otherInstructor: 'instructor', admin: 'admin' };
const allowed = (value) => !['401', '403'].includes(String(value));
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__', 'golden.json'), 'utf8'));

describe('route inventory (deny by default)', () => {
    test('every API route method has a catalogue entry', () => {
        const missing = [];
        for (const route of listApiRoutes()) {
            for (const method of exportedMethods(route)) if (!routeEntry(route, method)) missing.push(`${method} ${route}`);
        }
        expect(missing).toEqual([]);
    });

    test('every catalogue entry names a real module or a known tag', () => {
        const tags = new Set(['public', 'session', 'learner', 'secret', 'flag', 'mainAdmin']);
        const bad = ROUTE_CATALOGUE.filter((entry) => (entry.module && !MODULES[entry.module]) || (entry.tag && !tags.has(entry.tag)) || (!entry.module && !entry.tag));
        expect(bad).toEqual([]);
    });

    test('a route the catalogue does not know is denied, not guessed', () => {
        expect(routeEntry('/api/admin/something-new', 'GET')).toBeNull();
        expect(routeEntry('/api/brand-new-thing', 'POST')).toBeNull();
    });

    test('runtime paths match the same entries as their patterns', () => {
        expect(routeEntry('/api/courses/46', 'GET').tag).toBe('public');
        expect(routeEntry('/api/courses/sections', 'GET').module).toBe('courses');
        expect(routeEntry('/api/admin/books/7/cover', 'DELETE').module).toBe('books');
        expect(routeEntry('/api/certificates/verify/ABC', 'GET').tag).toBe('public');
        expect(routeEntry('/api/certificates/ABC/pdf', 'GET').tag).toBe('session');
        expect(routeEntry('/api/users/profile', 'GET')).toMatchObject({ module: 'users', self: true });
        expect(routeEntry('/api/users/12', 'GET').module).toBe('users');
    });
});

describe('can() reproduces the golden matrix for the built-in roles (no groups)', () => {
    const mismatches = [];
    for (const [route, methods] of Object.entries(golden)) {
        for (const [method, cell] of Object.entries(methods)) {
            const entry = routeEntry(route, method);
            for (const actor of ACTORS) {
                const role = ROLE_OF[actor];
                const handler = predictHandler(entry, method, role);
                if (handler !== 'skip' && (handler === 'allow') !== allowed(cell.handler[actor])) mismatches.push(`handler ${method} ${route} ${actor}: golden ${cell.handler[actor]}, can() ${handler}`);
                const proxy = predictProxy(entry, route, role);
                if (proxy !== 'skip' && (proxy === 'allow') !== allowed(cell.proxy[actor])) mismatches.push(`proxy ${method} ${route} ${actor}: golden ${cell.proxy[actor]}, can() ${proxy}`);
            }
        }
    }

    test('no mismatch at the handler or the proxy layer', () => {
        expect(mismatches).toEqual([]);
    });

    test('the comparison really covers the matrix (not everything skipped)', () => {
        let compared = 0;
        for (const [route, methods] of Object.entries(golden)) {
            for (const method of Object.keys(methods)) {
                if (predictHandler(routeEntry(route, method), method, 'learner') !== 'skip') compared += 1;
            }
        }
        expect(compared).toBeGreaterThanOrEqual(296); // all route-methods except flag/secret/same-origin gates (Phase 7 removed 9)
    });
});

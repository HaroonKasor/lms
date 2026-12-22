/** @jest-environment node */
// RBAC phase 1a: shadow mode is off by default, log-only, rate-limited and free
// of personal data; replaying today's proxy decisions produces no mismatch.
jest.mock('@/lib/session', () => ({
    ...jest.requireActual('@/lib/session'),
    verifySessionToken: jest.fn(async (token) => ({ learner: { uid: 101, role: 'learner', tv: 0 }, instructor: { uid: 103, role: 'instructor', tv: 0 }, admin: { uid: 105, role: 'admin', tv: 0 } })[token] || null),
}));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(async ({ where }) => ({ 101: { id: 101, status: 'active', tokenVersion: 0 }, 103: { id: 103, status: 'active', tokenVersion: 0 }, 105: { id: 105, status: 'active', tokenVersion: 0 } })[Number(where.id)] || null) },
        // Shadow mode loads the user's group grants (none here).
        department_users: { findMany: jest.fn(async () => []) },
        rbacVersion: { findUnique: jest.fn(async () => null) },
    },
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ...jest.requireActual('@/lib/server/enterprise-context'),
    ensureDefaultOrganization: jest.fn(async () => 1),
    listUserRoleCodes: jest.fn(async (id) => ({ 101: ['LEARNER'], 103: ['INSTRUCTOR'], 105: ['ADMIN'] })[Number(id)] || []),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })), clearRateLimitKey: jest.fn() }));

import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { ACTORS, samplePath } from './golden-support';
import { resetShadowLog, shadowCompare } from './shadow';
import { requireSession } from '@/lib/server/auth';
import { proxy } from '@/proxy';

const ROLE_OF = { anonymous: null, learner: 'learner', pendingLearner: 'learner', instructorOwner: 'instructor', otherInstructor: 'instructor', admin: 'admin' };
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__', 'golden.json'), 'utf8'));
let warn;

beforeEach(() => {
    resetShadowLog();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    delete process.env.RBAC_SHADOW;
});
afterEach(() => { warn.mockRestore(); delete process.env.RBAC_SHADOW; });

test('off by default: nothing is evaluated or logged', () => {
    expect(shadowCompare({ layer: 'proxy', path: '/api/users', method: 'GET', role: 'learner', legacyAllowed: true })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
});

describe('with RBAC_SHADOW=1', () => {
    beforeEach(() => { process.env.RBAC_SHADOW = '1'; });

    test('agreement is silent; a disagreement is logged once per window, without personal data', () => {
        expect(shadowCompare({ layer: 'proxy', path: '/api/admin/users/42', method: 'GET', role: 'admin', legacyAllowed: true })).toBeNull();
        const first = shadowCompare({ layer: 'proxy', path: '/api/admin/users/42', method: 'GET', role: 'instructor', legacyAllowed: true });
        expect(first).toEqual({ layer: 'proxy', route: '/api/admin/users/**', method: 'GET', role: 'instructor', groups: false, legacy: 'allow', rbac: 'deny', kind: 'rbac-narrower' });
        shadowCompare({ layer: 'proxy', path: '/api/admin/users/43', method: 'GET', role: 'instructor', legacyAllowed: true });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(/42|43/);
    });

    test('an unmapped route is reported with id-like segments masked (deny by default)', () => {
        const found = shadowCompare({ layer: 'proxy', path: '/api/brand-new/12345/thing', method: 'POST', role: 'admin', legacyAllowed: true });
        expect(found).toMatchObject({ route: 'unmapped /api/brand-new/:x/thing', rbac: 'deny' });
    });

    test('session layer reports only "can() would allow what today denies"', () => {
        // Legacy allow at requireSession is not final (in-handler checks may follow): not reported.
        expect(shadowCompare({ layer: 'session', path: '/api/enrollments/batch', method: 'POST', role: 'instructor', legacyAllowed: true })).toBeNull();
        // Legacy deny is final: can() allowing it is a real mismatch.
        expect(shadowCompare({ layer: 'session', path: '/api/admin/books', method: 'GET', role: 'instructor', legacyAllowed: false })).toMatchObject({ kind: 'rbac-wider' });
    });

    test('feature-flag, secret and same-origin gates are not compared', () => {
        expect(shadowCompare({ layer: 'proxy', path: '/api/xapi/statements', method: 'GET', role: 'learner', legacyAllowed: false })).toBeNull();
        expect(shadowCompare({ layer: 'session', path: '/api/cron/transcripts', method: 'POST', role: null, legacyAllowed: false })).toBeNull();
    });

    test('replaying every golden proxy decision produces no mismatch (shadow would be silent today)', () => {
        let compared = 0;
        for (const [route, methods] of Object.entries(golden)) {
            for (const [method, cell] of Object.entries(methods)) {
                for (const actor of ACTORS) {
                    const decision = cell.proxy[actor];
                    if (decision === '404') continue; // TinCan feature flag off
                    compared += 1;
                    shadowCompare({ layer: 'proxy', path: samplePath(route), method, role: ROLE_OF[actor], legacyAllowed: !['401', '403'].includes(decision) });
                }
            }
        }
        expect(compared).toBeGreaterThan(1500);
        expect(warn).not.toHaveBeenCalled();
    });

    test('the real proxy logs nothing for real routes and its answers do not change', async () => {
        const call = (pathname, token, method = 'GET') => proxy(new NextRequest(`http://localhost${pathname}`, { method, headers: token ? { cookie: `lms_session=${token}` } : {} }));
        expect((await call('/api/admin/users/trash', 'instructor')).status).toBe(403);
        expect((await call('/api/admin/books', 'instructor')).headers.get('x-middleware-next')).toBe('1');
        expect((await call('/api/me/profile', null)).status).toBe(401);
        expect((await call('/api/enrollments', 'instructor', 'POST')).status).toBe(403);
        expect(warn).not.toHaveBeenCalled();
    });

    test('requireSession answers exactly as before and logs nothing for an agreeing decision', async () => {
        const req = (token, url = 'http://localhost/api/admin/books') => new NextRequest(url, { headers: token ? { cookie: `lms_session=${token}` } : {} });
        expect((await requireSession(req(null))).response.status).toBe(401);
        expect((await requireSession(req('learner'), { requireAdmin: true, allowInstructor: true })).response.status).toBe(403);
        expect((await requireSession(req('instructor'), { requireAdmin: true, allowInstructor: true })).session.uid).toBe(103);
        expect((await requireSession(req('admin'), { requireAdmin: true })).session.uid).toBe(105);
        for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
        expect(warn).not.toHaveBeenCalled();
    });

    test('requireSession denying what can() would allow is reported (no change to the answer)', async () => {
        // /api/admin/books allows instructors in the catalogue; a guard that forgot allowInstructor shows up.
        const result = await requireSession(new NextRequest('http://localhost/api/admin/books', { headers: { cookie: 'lms_session=instructor' } }), { requireAdmin: true });
        expect(result.response.status).toBe(403);
        // The comparison runs after the answer (fire-and-forget, with the group grants loaded).
        for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
        expect(warn).toHaveBeenCalledWith('[rbac-shadow] mismatch', expect.objectContaining({ layer: 'session', route: '/api/admin/books', kind: 'rbac-wider' }));
    });
});

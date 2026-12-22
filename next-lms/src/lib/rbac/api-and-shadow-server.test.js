/** @jest-environment node */
// RBAC phase 1c: the admin API routes (main admin only) and the server-side
// shadow hooks (requireSession + page guards, with the user's group grants).
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(), getCookieStoreSession: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() } } }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1), listUserRoleCodes: jest.fn(async () => ['INSTRUCTOR']), mapRoleCodesToSessionRole: jest.requireActual('@/lib/server/enterprise-context').mapRoleCodesToSessionRole }));
jest.mock('@/lib/rbac/group-permissions', () => ({
    ...jest.requireActual('@/lib/rbac/group-permissions'),
    readGroupPermissions: jest.fn(async (id) => ({ group: { id }, version: 2, permissions: {}, unknownGrants: {} })),
    saveGroupPermissions: jest.fn(async ({ groupId, body }) => ({ group: { id: groupId }, version: body.version + 1 })),
    effectivePermissionsView: jest.fn(async ({ userId, role }) => ({ userId, role, modules: [] })),
}));
jest.mock('@/lib/rbac/load', () => ({ loadPermissions: jest.fn() }));
jest.mock('@/components/catalog/shellUser', () => ({ getShellUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn((to) => { throw Object.assign(new Error('NEXT_REDIRECT'), { to }); }) }));
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({})) }));

import prisma from '@/lib/prisma';
import { requireSession, getCookieStoreSession } from '@/lib/server/auth';
import { readGroupPermissions, saveGroupPermissions } from '@/lib/rbac/group-permissions';
import { loadPermissions } from '@/lib/rbac/load';
import { getShellUser } from '@/components/catalog/shellUser';
import { effectivePermissions } from './can';
import { resetShadowLog } from './shadow';
import { shadowPageDecision, shadowSessionDecision } from './shadow-server';
import { GET as modulesGet } from '@/app/api/admin/rbac/modules/route';
import { GET as grantsGet, PUT as grantsPut } from '@/app/api/admin/groups/[id]/permissions/route';
import { GET as userPermissionsGet } from '@/app/api/users/[id]/permissions/route';
import { requireStaff } from '@/components/admin/common/requireStaff';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import { requireAdminOnlyAccess } from '@/lib/server/admin-role-guard';

const admin = { uid: 1, role: 'admin', isAdmin: true, organizationId: 1 };
const req = (method = 'GET', body) => new Request('http://localhost/x', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = (id) => ({ params: Promise.resolve({ id }) });
let warn;

beforeEach(() => {
    jest.clearAllMocks();
    resetShadowLog();
    delete process.env.RBAC_SHADOW;
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    requireSession.mockResolvedValue({ session: admin, response: null });
});
afterEach(() => { warn.mockRestore(); delete process.env.RBAC_SHADOW; });

describe('admin API', () => {
    test('non-admins get the session gate answer; an admin session that is not the built-in ADMIN gets 403 ADMIN_ONLY', async () => {
        requireSession.mockResolvedValueOnce({ session: null, response: new Response(null, { status: 403 }) });
        expect((await modulesGet(req())).status).toBe(403);
        requireSession.mockResolvedValueOnce({ session: { uid: 2, role: 'instructor', isAdmin: true }, response: null });
        const response = await grantsGet(req(), params('7'));
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe('ADMIN_ONLY');
        expect(requireSession).toHaveBeenCalledWith(expect.anything(), { requireAdmin: true });
    });

    test('the catalogue is returned to the main admin', async () => {
        const body = await (await modulesGet(req())).json();
        expect(body.modules.length).toBeGreaterThan(20);
    });

    test.each(['abc', '0', '-3', '1.5'])('a bad group id %p is 404 GROUP_NOT_FOUND', async (id) => {
        const response = await grantsGet(req(), params(id));
        expect(response.status).toBe(404);
        expect(readGroupPermissions).not.toHaveBeenCalled();
    });

    test('GET and PUT reach the service with the parsed id and body', async () => {
        expect((await (await grantsGet(req(), params('7'))).json()).version).toBe(2);
        const put = await grantsPut(req('PUT', { version: 2, permissions: { courses: 'view' } }), params('7'));
        expect(put.status).toBe(200);
        expect(saveGroupPermissions).toHaveBeenCalledWith({ session: admin, groupId: 7, body: { version: 2, permissions: { courses: 'view' } } });
    });

    test('service errors keep their code and details; unknown errors are 500 without internals', async () => {
        saveGroupPermissions.mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409, code: 'STALE_VERSION', details: { version: 5 } }));
        const stale = await grantsPut(req('PUT', { version: 1, permissions: {} }), params('7'));
        expect(stale.status).toBe(409);
        expect(await stale.json()).toEqual({ error: { code: 'STALE_VERSION', message: 'stale', version: 5 } });
        saveGroupPermissions.mockRejectedValueOnce(new Error('db down: secret host'));
        const broken = await grantsPut(req('PUT', { version: 1, permissions: {} }), params('7'));
        expect(broken.status).toBe(500);
        expect(JSON.stringify(await broken.json())).not.toContain('secret');
    });

    test('GET /api/users/:id/permissions: 404 for a missing or trashed user, the view otherwise', async () => {
        prisma.user.findUnique.mockResolvedValueOnce(null);
        expect((await userPermissionsGet(req(), params('9'))).status).toBe(404);
        prisma.user.findUnique.mockResolvedValueOnce({ id: 9n, deletedAt: new Date(), purgedAt: null });
        expect((await userPermissionsGet(req(), params('9'))).status).toBe(404);
        prisma.user.findUnique.mockResolvedValueOnce({ id: 9n, deletedAt: null, purgedAt: null });
        expect(await (await userPermissionsGet(req(), params('9'))).json()).toEqual({ userId: 9, role: 'instructor', modules: [] });
    });
});

describe('server shadow hooks', () => {
    const grantsUsers = { permissions: effectivePermissions({ role: 'instructor', groups: [{ grants: { users: 'manage_all' } }] }), groupIds: [5], version: '1' };

    test('off by default: no database read', async () => {
        expect(shadowSessionDecision(new Request('http://localhost/api/users'), admin, true)).toBeNull();
        expect(shadowPageDecision({ path: '/admin-dashboard/manage-user/users', user: { uid: 3, role: 'instructor' }, legacyAllowed: false })).toBeNull();
        expect(loadPermissions).not.toHaveBeenCalled();
    });

    test('with RBAC_SHADOW=1 the user\'s group grants are used: a page today\'s guard refuses is reported as rbac-wider', async () => {
        process.env.RBAC_SHADOW = '1';
        loadPermissions.mockResolvedValue(grantsUsers);
        const found = await shadowPageDecision({ path: '/admin-dashboard/manage-user/users', user: { uid: 3, role: 'instructor' }, legacyAllowed: false });
        expect(found).toMatchObject({ layer: 'page-guard', route: '/admin-dashboard/manage-user/**', role: 'instructor', groups: true, rbac: 'allow', kind: 'rbac-wider' });
        expect(loadPermissions).toHaveBeenCalledWith({ userId: 3, organizationId: 1, role: 'instructor' });
        const session = await shadowSessionDecision(new Request('http://localhost/api/users'), { uid: 3, role: 'instructor', organizationId: 1 }, false);
        expect(session).toMatchObject({ layer: 'session', route: '/api/users', groups: true, kind: 'rbac-wider' });
    });

    test('a failing permission load never surfaces (shadow mode is log-only)', async () => {
        process.env.RBAC_SHADOW = '1';
        loadPermissions.mockRejectedValueOnce(new Error('db down'));
        await expect(shadowPageDecision({ path: '/admin-dashboard', user: { uid: 3, role: 'instructor' }, legacyAllowed: true })).resolves.toBeNull();
    });

    test('the three page guards answer as before and report to shadow mode', async () => {
        process.env.RBAC_SHADOW = '1';
        loadPermissions.mockResolvedValue({ permissions: effectivePermissions({ role: 'instructor' }), groupIds: [], version: '0' });
        getShellUser.mockResolvedValue({ id: 3, role: 'instructor' });
        expect(await requireStaff('/admin-dashboard/learn/course')).toEqual({ id: 3, role: 'instructor' });
        await expect(requireStaff('/admin-dashboard/report/audit-log', ['admin'])).rejects.toMatchObject({ to: '/dashboard' });
        expect(await requireAdminPage('/admin-dashboard/group')).toMatchObject({ allowed: false });
        getCookieStoreSession.mockResolvedValueOnce({ uid: 3, role: 'instructor', isAdmin: false, organizationId: 1 });
        await expect(requireAdminOnlyAccess({ nextPath: '/admin-dashboard/connection' })).rejects.toMatchObject({ to: '/dashboard' });
        for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
        expect(loadPermissions).toHaveBeenCalledTimes(4);
        // All four agree with can() for the instructor baseline: nothing logged.
        expect(warn).not.toHaveBeenCalled();
    });
});

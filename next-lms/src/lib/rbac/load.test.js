/** @jest-environment node */
// RBAC phase 1b: the database loader feeding can().
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));

import { BUILT_IN_BASELINE } from './catalogue';
import { bumpRbacVersion, clearPermissionCache, loadPermissions, loadUserGroups, rbacVersion } from './load';

function db({ memberships = [], version = null } = {}) {
    return {
        department_users: { findMany: jest.fn(async () => memberships) },
        rbacVersion: { findUnique: jest.fn(async () => (version === null ? null : { version: BigInt(version) })), upsert: jest.fn() },
    };
}
const membership = (id, status, grants) => ({ department_id: BigInt(id), departments: { status, group_permissions: Object.entries(grants).map(([module, level]) => ({ module, level })) } });

beforeEach(() => clearPermissionCache());

test('loadUserGroups returns every group with its grants; inactive groups are flagged', async () => {
    const fake = db({ memberships: [membership(4, 'active', { reports: 'view' }), membership(5, 'inactive', { users: 'manage_all' })] });
    expect(await loadUserGroups({ userId: 7, organizationId: 1, db: fake })).toEqual([
        { groupId: 4, active: true, grants: { reports: 'view' } },
        { groupId: 5, active: false, grants: { users: 'manage_all' } },
    ]);
    expect(fake.department_users.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: 7n, organization_id: 1n } }));
});

test('no groups and no grants: exactly the built-in baseline (zero behaviour change)', async () => {
    for (const role of ['admin', 'instructor', 'learner']) {
        const { permissions } = await loadPermissions({ userId: 7, organizationId: 1, role, db: db() });
        expect(permissions).toEqual(BUILT_IN_BASELINE[role]);
    }
});

test('active group grants are united with the baseline; inactive ones and unknown modules are ignored', async () => {
    const fake = db({ memberships: [membership(4, 'active', { ai_insights: 'view', reports: 'view', made_up: 'manage_all' }), membership(5, 'active', { courses: 'manage_own' }), membership(6, 'inactive', { users: 'manage_all' })] });
    const { permissions, groupIds } = await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake });
    expect(permissions.ai_insights).toEqual({ read: 'all', write: 'none' });
    // reports offers off / own / all only: a stored "view" grants nothing.
    expect(permissions.reports).toEqual({ read: 'none', write: 'none' });
    expect(permissions.courses).toEqual({ read: 'own', write: 'own' });
    expect(permissions.users).toEqual({ read: 'none', write: 'none' });
    expect(permissions).not.toHaveProperty('made_up');
    expect(groupIds).toEqual([4, 5]);
});

test('the cache is reused until the organisation version changes, then reloaded', async () => {
    const fake = db({ memberships: [membership(4, 'active', { ai_insights: 'view' })], version: 3 });
    await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake, now: 1000 });
    await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake, now: 2000 });
    expect(fake.department_users.findMany).toHaveBeenCalledTimes(1);
    fake.rbacVersion.findUnique.mockResolvedValueOnce({ version: 4n });
    fake.department_users.findMany.mockResolvedValueOnce([]);
    const after = await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake, now: 3000 });
    expect(fake.department_users.findMany).toHaveBeenCalledTimes(2);
    expect(after.permissions.ai_insights).toEqual({ read: 'none', write: 'none' });
    expect(after.version).toBe('4');
});

test('a cached set also expires after 5 minutes, and is per user and per role', async () => {
    const fake = db({ version: 1 });
    await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake, now: 0 });
    await loadPermissions({ userId: 8, organizationId: 1, role: 'learner', db: fake, now: 0 });
    await loadPermissions({ userId: 7, organizationId: 1, role: 'instructor', db: fake, now: 0 });
    await loadPermissions({ userId: 7, organizationId: 1, role: 'learner', db: fake, now: 5 * 60 * 1000 + 1 });
    expect(fake.department_users.findMany).toHaveBeenCalledTimes(4);
});

test('rbacVersion defaults to 0; bumpRbacVersion upserts an increment', async () => {
    expect(await rbacVersion(1, db())).toBe('0');
    const fake = db();
    await bumpRbacVersion(fake, 1);
    expect(fake.rbacVersion.upsert).toHaveBeenCalledWith({ where: { organizationId: 1n }, create: { organizationId: 1n, version: 1n }, update: { version: { increment: 1n } } });
});

/** @jest-environment node */
// RBAC phase 1c: group permission grants, the membership guard, revocation,
// the effective-permissions view, and the admin API (main admin only).
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/demo-protection', () => ({ isDemoProtectedUser: jest.fn((user) => String(user?.username || '').startsWith('demo-')) }));

import { writeAdminAudit } from '@/lib/server/admin-audit';
import { MODULE_KEYS } from './catalogue';
import {
    assertMainAdmin, catalogueView, effectivePermissionsView, guardMembershipChange, isMainAdmin,
    onGroupStatusChange, readGroupPermissions, saveGroupPermissions,
} from './group-permissions';

const admin = { uid: 1, role: 'admin', isAdmin: true };

/** A tiny stateful stand-in for the Prisma calls the service makes. */
function fakeDb({ groups = {}, grants = [], versions = {}, members = {}, users = {} } = {}) {
    const state = { grants: grants.map((g) => ({ ...g })), versions: { ...versions }, rbac: 0n, tokenBumps: [] };
    const db = {
        state,
        departmentGroupMetadata: { findUnique: jest.fn(async ({ where }) => groups[String(where.legacyGroupId)] || null) },
        groupPermission: {
            findMany: jest.fn(async ({ where }) => state.grants.filter((g) => (where.departmentId?.in ? where.departmentId.in.map(String).includes(String(g.departmentId)) : String(g.departmentId) === String(where.departmentId)) && (!where.level || g.level !== where.level.not))),
            deleteMany: jest.fn(async ({ where }) => { state.grants = state.grants.filter((g) => !(String(g.departmentId) === String(where.departmentId) && where.module.in.includes(g.module))); }),
            upsert: jest.fn(async ({ where, create, update }) => {
                const key = where.departmentId_module;
                const row = state.grants.find((g) => String(g.departmentId) === String(key.departmentId) && g.module === key.module);
                if (row) Object.assign(row, update); else state.grants.push({ ...create });
            }),
        },
        groupPermissionVersion: {
            findUnique: jest.fn(async ({ where }) => (state.versions[String(where.departmentId)] === undefined ? null : { version: state.versions[String(where.departmentId)] })),
            updateMany: jest.fn(async ({ where, data }) => {
                if (state.versions[String(where.departmentId)] !== where.version) return { count: 0 };
                state.versions[String(where.departmentId)] = data.version; return { count: 1 };
            }),
            create: jest.fn(async ({ data }) => {
                if (state.versions[String(data.departmentId)] !== undefined) throw Object.assign(new Error('dup'), { code: 'P2002' });
                state.versions[String(data.departmentId)] = data.version;
            }),
        },
        department_users: { findMany: jest.fn(async ({ where }) => (members[String(where.department_id)] || []).map((id) => ({ user_id: BigInt(id) }))) },
        user: {
            updateMany: jest.fn(async ({ where }) => { state.tokenBumps.push(...where.id.in.map(Number)); return { count: where.id.in.length }; }),
            update: jest.fn(async ({ where }) => { state.tokenBumps.push(Number(where.id)); }),
            findUnique: jest.fn(async ({ where }) => users[Number(where.id)] || null),
        },
        rbacVersion: {
            findUnique: jest.fn(async () => (state.rbac ? { version: state.rbac } : null)),
            upsert: jest.fn(async () => { state.rbac += 1n; }),
        },
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return db;
}
const group = (dept, patch = {}) => ({ departmentId: BigInt(dept), organizationId: 1n, roleCode: 'LEARNER', isSystemDefault: false, department: { id: BigInt(dept), code: `G${dept}`, name: `กลุ่ม ${dept}`, status: 'active' }, ...patch });
const offAll = () => Object.fromEntries(MODULE_KEYS.map((key) => [key, 'off']));

beforeEach(() => jest.clearAllMocks());

describe('main admin', () => {
    test('only the built-in ADMIN is the main admin', () => {
        expect(isMainAdmin(admin)).toBe(true);
        expect(isMainAdmin({ uid: 2, role: 'instructor', isAdmin: false })).toBe(false);
        expect(isMainAdmin({ uid: 3, role: 'instructor', isAdmin: true })).toBe(false);
        expect(isMainAdmin(null)).toBe(false);
        expect(() => assertMainAdmin({ uid: 2, role: 'learner' })).toThrow(expect.objectContaining({ status: 403, code: 'ADMIN_ONLY' }));
    });

    test('the catalogue lists every module with its levels and category', () => {
        const view = catalogueView();
        expect(view.levels).toEqual(['off', 'view', 'manage_own', 'manage_all']);
        expect(view.modules.map((m) => m.key)).toEqual(MODULE_KEYS);
        expect(view.modules.find((m) => m.key === 'reports')).toEqual({ key: 'reports', category: 'reports', levels: ['off', 'manage_own', 'manage_all'], ownRule: 'assigned' });
    });
});

describe('read and save grants', () => {
    test('read: all modules (off by default), unknown grants kept apart, version, members, system flags', async () => {
        const db = fakeDb({ groups: { 7: group(70, { isSystemDefault: true, roleCode: 'INSTRUCTOR' }) }, grants: [{ departmentId: 70n, module: 'reports', level: 'manage_all' }, { departmentId: 70n, module: 'legacy_x', level: 'view' }], versions: { 70: 3 }, members: { 70: [11, 12] } });
        const view = await readGroupPermissions(7, db);
        expect(view).toMatchObject({ version: 3, memberCount: 2, carriesPermissions: true, unknownGrants: { legacy_x: 'view' }, group: { id: 7, system: true, locked: false, wideImpact: true } });
        expect(view.permissions).toEqual({ ...offAll(), reports: 'manage_all' });
    });

    test('a missing group is 404', async () => {
        await expect(readGroupPermissions(99, fakeDb())).rejects.toMatchObject({ status: 404, code: 'GROUP_NOT_FOUND' });
        await expect(readGroupPermissions(-1, fakeDb())).rejects.toMatchObject({ status: 404 });
    });

    test('save (first time): version 0 → 1, rows written, raising only bumps the rbac version, audited with the diff', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, members: { 70: [11, 12] } });
        const result = await saveGroupPermissions({ session: admin, groupId: 7, body: { version: 0, permissions: { reports: 'manage_own', courses: 'view' } }, db });
        expect(result.version).toBe(1);
        expect(result.permissions).toMatchObject({ reports: 'manage_own', courses: 'view', users: 'off' });
        expect(result.sessionsRevoked).toBe(false);
        expect(db.state.tokenBumps).toEqual([]);
        expect(db.state.rbac).toBe(1n);
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({
            action: 'GROUP_PERMISSIONS_UPDATE', entity: 'GROUP', entityId: 7,
            details: { diff: [{ module: 'courses', from: 'off', to: 'view' }, { module: 'reports', from: 'off', to: 'manage_own' }], memberCount: 2, sessionsRevoked: false, wideImpact: false },
        }));
    });

    test('lowering a grant (incl. to off by omission) ends every member\'s sessions', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, grants: [{ departmentId: 70n, module: 'courses', level: 'manage_all' }, { departmentId: 70n, module: 'reports', level: 'manage_own' }], versions: { 70: 1 }, members: { 70: [11, 12] } });
        const result = await saveGroupPermissions({ session: admin, groupId: 7, body: { version: 1, permissions: { courses: 'view' } }, db });
        expect(result.sessionsRevoked).toBe(true);
        expect(db.state.tokenBumps.sort()).toEqual([11, 12]);
        expect(result.permissions).toMatchObject({ courses: 'view', reports: 'off' });
        expect(db.state.grants.map((g) => g.module)).toEqual(['courses']);
        expect(result.changes).toEqual([{ module: 'courses', from: 'manage_all', to: 'view' }, { module: 'reports', from: 'manage_own', to: 'off' }]);
    });

    test('view → manage_own lowers read (all → own): treated as a lowering', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, grants: [{ departmentId: 70n, module: 'courses', level: 'view' }], versions: { 70: 1 }, members: { 70: [11] } });
        expect((await saveGroupPermissions({ session: admin, groupId: 7, body: { version: 1, permissions: { courses: 'manage_own' } }, db })).sessionsRevoked).toBe(true);
    });

    test('a lowering on an inactive group revokes nothing (its grants did not apply)', async () => {
        const db = fakeDb({ groups: { 7: group(70, { department: { id: 70n, code: 'G', name: 'g', status: 'inactive' } }) }, grants: [{ departmentId: 70n, module: 'courses', level: 'manage_all' }], versions: { 70: 1 }, members: { 70: [11] } });
        expect((await saveGroupPermissions({ session: admin, groupId: 7, body: { version: 1, permissions: {} }, db })).sessionsRevoked).toBe(false);
        expect(db.state.tokenBumps).toEqual([]);
    });

    test('a stale version is 409 STALE_VERSION with the current state; nothing is written', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, grants: [{ departmentId: 70n, module: 'courses', level: 'view' }], versions: { 70: 4 } });
        await expect(saveGroupPermissions({ session: admin, groupId: 7, body: { version: 3, permissions: {} }, db })).rejects.toMatchObject({ status: 409, code: 'STALE_VERSION', details: { version: 4, permissions: expect.objectContaining({ courses: 'view' }) } });
        expect(db.groupPermission.deleteMany).not.toHaveBeenCalled();
    });

    test('a concurrent save that wins first makes the other one stale (CAS on the version row)', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, versions: { 70: 2 } });
        db.groupPermissionVersion.updateMany.mockResolvedValueOnce({ count: 0 });
        await expect(saveGroupPermissions({ session: admin, groupId: 7, body: { version: 2, permissions: { courses: 'view' } }, db })).rejects.toMatchObject({ code: 'STALE_VERSION' });
    });

    test('the ADMINISTRATOR system group is locked: 409 GROUP_PERMISSIONS_LOCKED', async () => {
        const db = fakeDb({ groups: { 1: group(10, { isSystemDefault: true, roleCode: 'ADMIN' }) } });
        await expect(saveGroupPermissions({ session: admin, groupId: 1, body: { version: 0, permissions: {} }, db })).rejects.toMatchObject({ status: 409, code: 'GROUP_PERMISSIONS_LOCKED' });
    });

    test('INSTRUCTOR/LEARNER system groups save with wideImpact for the UI confirm', async () => {
        const db = fakeDb({ groups: { 3: group(30, { isSystemDefault: true, roleCode: 'LEARNER' }) } });
        expect((await saveGroupPermissions({ session: admin, groupId: 3, body: { version: 0, permissions: { ai_insights: 'view' } }, db })).wideImpact).toBe(true);
    });

    test.each([
        [{ version: 0, permissions: { courses: 'superuser' } }, 'INVALID_LEVEL'],
        [{ version: 0, permissions: { reports: 'view' } }, 'LEVEL_NOT_SUPPORTED'],
        [{ version: 0, permissions: { new_thing: 'view' } }, 'UNKNOWN_MODULE'],
        [{ version: '0', permissions: {} }, 'INVALID_VERSION'],
        [{ version: 0, permissions: [] }, 'INVALID_PERMISSIONS'],
        [{ version: 0, permissions: {}, role: 'admin' }, 'UNKNOWN_FIELD'],
        [null, 'INVALID_BODY'],
    ])('invalid body %j → 400 %s', async (body, code) => {
        const db = fakeDb({ groups: { 7: group(70) } });
        await expect(saveGroupPermissions({ session: admin, groupId: 7, body, db })).rejects.toMatchObject({ status: 400, code });
    });

    test('grants unknown to the screen are carried through unchanged (sent back as stored)', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, grants: [{ departmentId: 70n, module: 'legacy_x', level: 'view' }] });
        const result = await saveGroupPermissions({ session: admin, groupId: 7, body: { version: 0, permissions: { legacy_x: 'view', courses: 'view' } }, db });
        expect(result.unknownGrants).toEqual({ legacy_x: 'view' });
        expect(db.state.grants.find((g) => g.module === 'legacy_x')).toBeTruthy();
        await expect(saveGroupPermissions({ session: admin, groupId: 7, body: { version: 1, permissions: { legacy_x: 'manage_all' } }, db })).rejects.toMatchObject({ code: 'UNKNOWN_MODULE' });
    });

    test('a non-main-admin never saves', async () => {
        await expect(saveGroupPermissions({ session: { uid: 2, role: 'instructor', isAdmin: false }, groupId: 7, body: { version: 0, permissions: {} }, db: fakeDb() })).rejects.toMatchObject({ status: 403, code: 'ADMIN_ONLY' });
    });
});

describe('membership guard (every membership path calls it)', () => {
    const carrying = () => fakeDb({ grants: [{ departmentId: 70n, module: 'reports', level: 'manage_all' }], users: { 9: { id: 9n, username: 'somchai', email: 's@example.test' }, 8: { id: 8n, username: 'demo-learner', email: 'demo@local.test' } } });

    test('plain groups: nothing is checked, revoked or bumped (today\'s behaviour)', async () => {
        const db = fakeDb();
        expect(await guardMembershipChange(db, { organizationId: 1, userId: 9, before: [10n], after: [11n], actor: { uid: 2, role: 'instructor' } })).toEqual({ carrying: false });
        expect(db.state.rbac).toBe(0n);
    });

    test('no change at all is a no-op', async () => {
        const db = carrying();
        expect(await guardMembershipChange(db, { organizationId: 1, userId: 9, before: [70n], after: [70n], actor: null })).toEqual({ carrying: false });
    });

    test('a non-main-admin touching a permission-carrying group is 403 ADMIN_ONLY', async () => {
        await expect(guardMembershipChange(carrying(), { organizationId: 1, userId: 9, before: [], after: [70n], actor: { uid: 2, role: 'instructor', isAdmin: false } })).rejects.toMatchObject({ status: 403, code: 'ADMIN_ONLY' });
    });

    test('a demo account cannot be moved in or out of a permission-carrying group', async () => {
        await expect(guardMembershipChange(carrying(), { organizationId: 1, userId: 8, before: [], after: [70n], actor: admin })).rejects.toMatchObject({ status: 403, code: 'DEMO_PROTECTED' });
    });

    test('adding bumps the rbac version only; removing also ends that user\'s sessions', async () => {
        const db = carrying();
        expect(await guardMembershipChange(db, { organizationId: 1, userId: 9, before: [], after: [70n], actor: admin })).toEqual({ carrying: true, sessionsRevoked: false });
        expect(db.state.tokenBumps).toEqual([]);
        expect(await guardMembershipChange(db, { organizationId: 1, userId: 9, before: [70n], after: [], actor: admin })).toEqual({ carrying: true, sessionsRevoked: true });
        expect(db.state.tokenBumps).toEqual([9]);
        expect(db.state.rbac).toBe(2n);
    });
});

describe('group status change', () => {
    test('deactivating a permission-carrying group ends every member\'s sessions; activating bumps the version', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, grants: [{ departmentId: 70n, module: 'reports', level: 'manage_all' }], members: { 70: [11, 12] } });
        expect(await onGroupStatusChange({ groupId: 7, wasActive: true, isActive: false, db })).toEqual({ revoked: 2 });
        expect(await onGroupStatusChange({ groupId: 7, wasActive: false, isActive: true, db })).toEqual({ revoked: 0 });
        expect(db.state.rbac).toBe(2n);
    });

    test('plain groups and unchanged status do nothing', async () => {
        const db = fakeDb({ groups: { 7: group(70) }, members: { 70: [11] } });
        expect(await onGroupStatusChange({ groupId: 7, wasActive: true, isActive: false, db })).toBeNull();
        expect(await onGroupStatusChange({ groupId: 7, wasActive: true, isActive: true, db })).toBeNull();
        expect(db.state.tokenBumps).toEqual([]);
    });
});

describe('effective permissions view', () => {
    test('per module scopes with sources (baseline and active groups); inactive groups listed apart', async () => {
        const db = fakeDb();
        db.department_users.findMany.mockResolvedValueOnce([
            { departments: { name: 'ทีมรายงาน', status: 'active', group_metadata: { legacyGroupId: 5n }, group_permissions: [{ module: 'reports', level: 'manage_all' }, { module: 'courses', level: 'view' }] } },
            { departments: { name: 'เก่า', status: 'inactive', group_metadata: { legacyGroupId: 6n }, group_permissions: [{ module: 'users', level: 'manage_all' }] } },
        ]);
        const view = await effectivePermissionsView({ userId: 9, organizationId: 1, role: 'instructor', db });
        const reports = view.modules.find((m) => m.key === 'reports');
        expect(reports).toEqual({ key: 'reports', category: 'reports', read: 'all', write: 'all', sources: [{ type: 'baseline', role: 'instructor', read: 'own', write: 'own' }, { type: 'group', groupId: 5, name: 'ทีมรายงาน', level: 'manage_all' }] });
        expect(view.modules.find((m) => m.key === 'courses')).toMatchObject({ read: 'all', write: 'own' });
        expect(view.modules.find((m) => m.key === 'users')).toMatchObject({ read: 'none', write: 'none', sources: [] });
        expect(view.inactiveGroups).toEqual([{ groupId: 6, name: 'เก่า' }]);
        expect(view).toMatchObject({ userId: 9, role: 'instructor', version: '0' });
    });
});

/** @jest-environment node */
// RBAC phase 1c: every membership write goes through the guard with the acting
// session (group member routes, PUT/POST /api/users selectedGroups, user
// delete, CSV import all call setUserGroups/deleteUserGroups).
jest.mock('@/lib/rbac/group-permissions', () => ({ guardMembershipChange: jest.fn(async () => ({ carrying: false })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/prisma', () => {
    const db = {
        department_users: { findMany: jest.fn(async () => []), deleteMany: jest.fn(), createMany: jest.fn() },
        departmentGroupMetadata: { findMany: jest.fn(async () => []) },
        learningAsset: { findFirst: jest.fn(async () => null), create: jest.fn(), update: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn(async () => []) },
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});

import prisma from '@/lib/prisma';
import { guardMembershipChange } from '@/lib/rbac/group-permissions';
import { addUserToGroup, deleteUserGroups, moveUserBetweenGroups, removeUserFromGroup, setUserGroups } from '@/lib/server/user-group-membership-db';

const actor = { uid: 1, role: 'admin', isAdmin: true };
beforeEach(() => jest.clearAllMocks());

test('setUserGroups runs the guard with the current and the requested groups before writing', async () => {
    prisma.department_users.findMany.mockImplementation(async ({ select }) => (select?.department_id ? [{ department_id: 10n }] : []));
    prisma.departmentGroupMetadata.findMany.mockResolvedValueOnce([{ departmentId: 11n }]);
    await setUserGroups(prisma, { organizationId: 1, userId: 9, groups: ['team_b'], actor });
    expect(guardMembershipChange).toHaveBeenCalledWith(prisma, { organizationId: 1, userId: 9, before: [10n], after: [11n], actor });
    expect(guardMembershipChange.mock.invocationCallOrder[0]).toBeLessThan(prisma.department_users.deleteMany.mock.invocationCallOrder[0]);
});

test('a guard refusal stops the write', async () => {
    guardMembershipChange.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 403, code: 'ADMIN_ONLY' }));
    await expect(setUserGroups(prisma, { organizationId: 1, userId: 9, groups: ['X'], actor })).rejects.toMatchObject({ code: 'ADMIN_ONLY' });
    expect(prisma.department_users.deleteMany).not.toHaveBeenCalled();
    expect(prisma.department_users.createMany).not.toHaveBeenCalled();
});

test('a membership write without an actor is a programming error (no silent bypass)', async () => {
    await expect(setUserGroups(prisma, { organizationId: 1, userId: 9, groups: [] })).rejects.toThrow('actor');
    await expect(deleteUserGroups(prisma, { organizationId: 1, userId: 9 })).rejects.toThrow('actor');
    expect(guardMembershipChange).not.toHaveBeenCalled();
});

test('deleteUserGroups (user moved to trash) is guarded as leaving every group', async () => {
    prisma.department_users.findMany.mockResolvedValueOnce([{ department_id: 10n }, { department_id: 12n }]);
    await deleteUserGroups(prisma, { organizationId: 1, userId: 9, actor });
    expect(guardMembershipChange).toHaveBeenCalledWith(prisma, { organizationId: 1, userId: 9, before: [10n, 12n], after: [], actor });
});

test.each([
    ['addUserToGroup', () => addUserToGroup({ groupCode: 'A', userId: 9, actor })],
    ['removeUserFromGroup', () => removeUserFromGroup({ groupCode: 'A', userId: 9, actor })],
    ['moveUserBetweenGroups', () => moveUserBetweenGroups({ fromGroupCode: 'A', toGroupCode: 'B', userId: 9, actor })],
])('%s passes the actor to the guard', async (_name, run) => {
    await run();
    expect(guardMembershipChange).toHaveBeenCalledWith(prisma, expect.objectContaining({ userId: 9, actor }));
});

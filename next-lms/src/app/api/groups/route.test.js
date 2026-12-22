/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn(async (request) => ({ data: await request.json() })) }));
jest.mock('@/lib/server/group-directory-db', () => ({ createGroupInDb: jest.fn(), deleteGroupFromDb: jest.fn(), getGroupByIdFromDb: jest.fn(), listGroupsFromDb: jest.fn(), updateGroupInDb: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findFirst: jest.fn() } } }));
jest.mock('@/lib/server/user-group-membership-db', () => ({ addUserToGroup: jest.fn(), listGroupMembers: jest.fn(), moveUserBetweenGroups: jest.fn(), removeUserFromGroup: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { createGroupInDb, deleteGroupFromDb, getGroupByIdFromDb, updateGroupInDb } from '@/lib/server/group-directory-db';
import { addUserToGroup, moveUserBetweenGroups, removeUserFromGroup } from '@/lib/server/user-group-membership-db';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { DELETE, POST, PUT } from './route';

const admin = { uid: 1, isAdmin: true, user: { username: 'admin', email: 'admin@example.test' } };
const request = (method, url, body) => new Request(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => { jest.clearAllMocks(); requireSession.mockResolvedValue({ session: admin, response: null }); getGroupByIdFromDb.mockResolvedValue({ group: { id: 4, code: 'TEAM_A', name: 'Team A' } }); prisma.user.findFirst.mockResolvedValue({ id: 9, status: 'active', deletedAt: null, purgedAt: null }); });

test('group CRUD is admin-only and every mutation is audited', async () => {
    createGroupInDb.mockResolvedValue({ id: 4, code: 'TEAM_A', name: 'Team A' }); updateGroupInDb.mockResolvedValue({ id: 4, code: 'TEAM_B', name: 'Team B' });
    expect((await POST(request('POST', 'http://localhost/api/groups', { name: 'Team A', code: 'TEAM_A' }))).status).toBe(200);
    expect((await PUT(request('PUT', 'http://localhost/api/groups?id=4', { name: 'Team B' }))).status).toBe(200);
    expect((await DELETE(request('DELETE', 'http://localhost/api/groups?id=4'))).status).toBe(200);
    expect(createGroupInDb).toHaveBeenCalled(); expect(updateGroupInDb).toHaveBeenCalledWith(4, expect.objectContaining({ name: 'Team B' })); expect(deleteGroupFromDb).toHaveBeenCalledWith(4); expect(writeAdminAudit).toHaveBeenCalledTimes(3);
});

test('membership add, move, and remove use explicit operations', async () => {
    await POST(request('POST', 'http://localhost/api/groups', { groupId: 4, memberId: 9 }));
    await PUT(request('PUT', 'http://localhost/api/groups?id=5', { fromGroupId: 4, moveMemberId: 9 }));
    await DELETE(request('DELETE', 'http://localhost/api/groups?id=4&memberId=9'));
    // Every membership write carries the acting session (RBAC 1c membership guard).
    expect(addUserToGroup).toHaveBeenCalledWith({ groupCode: 'TEAM_A', userId: 9, actor: admin }); expect(moveUserBetweenGroups).toHaveBeenCalledWith({ fromGroupCode: 'TEAM_A', toGroupCode: 'TEAM_A', userId: 9, actor: admin }); expect(removeUserFromGroup).toHaveBeenCalledWith({ groupCode: 'TEAM_A', userId: 9, actor: admin });
});

test('group endpoints return the supplied access-control response', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: new Response(null, { status: 401 }) });
    expect((await POST(request('POST', 'http://localhost/api/groups', { name: 'Nope' }))).status).toBe(401);
});

test.each([['GROUP_HAS_MEMBERS', 'ไม่สามารถลบกลุ่มที่ยังมีสมาชิกได้'], ['GROUP_USED_BY_ROUND', 'ไม่สามารถลบกลุ่มที่ถูกใช้จำกัดรอบเรียนได้']])('delete-blocked errors remain coded and Thai (%s)', async (code, message) => {
    deleteGroupFromDb.mockRejectedValueOnce(Object.assign(new Error(message), { status: 409, code }));
    const response = await DELETE(request('DELETE', 'http://localhost/api/groups?id=4'));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code, message } });
});

describe('QA round 4 R4-8: adding a member checks the user first', () => {
    const add = (memberId) => POST(request('POST', 'http://localhost/api/groups', { groupId: 4, memberId }));

    test.each([['not an id', 'abc'], ['negative', -3], ['fraction', 1.5]])('a %s member id is 404 USER_NOT_FOUND', async (_label, memberId) => {
        const response = await add(memberId);
        expect(response.status).toBe(404);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'USER_NOT_FOUND', field: 'memberId' } });
        expect(addUserToGroup).not.toHaveBeenCalled();
    });

    test('a user that does not exist in this organization is 404', async () => {
        prisma.user.findFirst.mockResolvedValueOnce(null);
        const response = await add(999999);
        expect(response.status).toBe(404);
        expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 999999, organization_users: { some: { organization_id: 1 } } } }));
        expect(addUserToGroup).not.toHaveBeenCalled();
    });

    test.each([
        ['trashed', { deletedAt: new Date() }],
        ['purged', { purgedAt: new Date() }],
        ['closed', { status: 'closed' }],
    ])('a %s user is 409 USER_NOT_AVAILABLE', async (_label, patch) => {
        prisma.user.findFirst.mockResolvedValueOnce({ id: 9, status: 'active', deletedAt: null, purgedAt: null, ...patch });
        const response = await add(9);
        expect(response.status).toBe(409);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'USER_NOT_AVAILABLE' } });
        expect(addUserToGroup).not.toHaveBeenCalled();
        expect(writeAdminAudit).not.toHaveBeenCalled();
    });

    test('an unknown group is 404 before the user is looked up', async () => {
        getGroupByIdFromDb.mockResolvedValueOnce({ group: null });
        expect((await add(9)).status).toBe(404);
        expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });
});

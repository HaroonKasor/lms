/** @jest-environment node */
// 4b item 6: instructor options — ids and display names only.
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findFirst: jest.fn(), findMany: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 8),
    getUserDisplayName: jest.requireActual('@/lib/server/enterprise-context').getUserDisplayName,
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const get = () => GET(new Request('http://localhost/api/admin/courses/instructor-options'));
const row = (id, firstName, lastName) => ({ id: BigInt(id), username: `user${id}`, email: `u${id}@example.test`, profile: { firstName, lastName } });

beforeEach(() => jest.clearAllMocks());

test('admin: active instructors and admins of the organization, ids and names only', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
    prisma.user.findMany.mockResolvedValue([row(36, 'ผู้ดูแล', 'สาธิต'), row(37, 'อาจารย์', 'สาธิต')]);
    const body = await (await get()).json();
    expect(body).toEqual({ items: [{ id: 36, displayName: 'ผู้ดูแล สาธิต' }, { id: 37, displayName: 'อาจารย์ สาธิต' }] });
    const { where, select } = prisma.user.findMany.mock.calls[0][0];
    expect(where).toEqual(expect.objectContaining({ status: 'active', deletedAt: null }));
    expect(where.organization_users.some.organization_id).toBe(8);
    expect(where.organization_users.some.user_roles.some.roles.code.in).toEqual(['INSTRUCTOR', 'ADMIN']);
    expect(select).not.toHaveProperty('email');
});

test('instructor: only themselves', async () => {
    requireSession.mockResolvedValue({ session: { uid: 37, role: 'instructor', isAdmin: false }, response: null });
    prisma.user.findFirst.mockResolvedValue(row(37, 'อาจารย์', 'สาธิต'));
    const body = await (await get()).json();
    expect(body).toEqual({ items: [{ id: 37, displayName: 'อาจารย์ สาธิต' }] });
    expect(prisma.user.findFirst.mock.calls[0][0].where.id).toBe(37);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
});

test('learners are refused by the session check', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 403 }) });
    expect((await get()).status).toBe(403);
});

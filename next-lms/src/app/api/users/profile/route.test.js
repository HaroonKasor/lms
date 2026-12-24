/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    user: { findFirst: jest.fn() },
    enrollment: { count: jest.fn(), findFirst: jest.fn() },
    certificate: { count: jest.fn() },
    userRole: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    listUserRoleCodes: jest.fn(async () => ['LEARNER']),
    getUserDisplayName: (user) => user.username,
    mapRoleCodesToSessionRole: () => 'learner',
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const self = { id: 7, username: 'qa-cxv-self', email: 'qa-cxv-self@example.test', status: 'active' };
const other = { id: 8, username: 'qa-cxv-other', email: 'qa-cxv-other@example.test', status: 'active' };
const get = (query = '') => GET(new Request(`http://localhost/api/users/profile?${query}`));

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: self.id, user: self, isAdmin: false }, response: null });
    prisma.user.findFirst.mockImplementation(async ({ where }) => {
        const ids = where.OR || [where];
        return [other, self].find((user) => ids.some((selector) =>
            selector.id === user.id || selector.username === user.username
        ));
    });
    prisma.enrollment.count.mockResolvedValue(1);
    prisma.certificate.count.mockResolvedValue(0);
    prisma.userRole.findFirst.mockResolvedValue(null);
    prisma.enrollment.findFirst.mockResolvedValue(null);
});

test.each([
    'userId=8&username=qa-cxv-self%40example.test',
    'userId=7&username=qa-cxv-other',
    'userId=8',
    'userId=7&userId=8',
    'username=qa-cxv-self&username=qa-cxv-other',
    'userId=abc&username=qa-cxv-self',
    'username=qa-cxv-other',
])('a learner cannot read another user (%s)', async (query) => {
    const response = await get(query);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.enrollment.count).not.toHaveBeenCalled();
});

test.each(['', 'userId=7', 'username=QA-CXV-SELF', 'userId=7&username=qa-cxv-self%40example.test'])('self lookup uses only the session id (%s)', async (query) => {
    const response = await get(query);
    expect(response.status).toBe(200);
    expect((await response.json()).id).toBe(self.id);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: self.id } }));
});

test('admin may still select another user by id', async () => {
    requireSession.mockResolvedValue({ session: { uid: self.id, user: self, isAdmin: true }, response: null });
    const response = await get('userId=8');
    expect(response.status).toBe(200);
    expect((await response.json()).id).toBe(other.id);
});

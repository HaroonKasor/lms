/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() }, enrollment: { count: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1), getUserDisplayName: jest.fn(() => 'Ada Lovelace'), listUserRoleCodes: jest.fn(async () => ['LEARNER']), mapRoleCodesToSessionRole: jest.fn(() => 'learner') }));
jest.mock('@/lib/server/user-group-membership-db', () => ({ getUserGroupMapByUserIds: jest.fn(async () => new Map([[7, ['TEAM_A']]])) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const context = { params: Promise.resolve({ id: '7' }) };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
});

test('admin user detail uses an allowlist and exposes learning-history warning data', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 7n, username: 'ada', email: 'ada@example.test', emailVerified: true, status: 'active', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-02'), lastLoginAt: new Date('2026-01-03'), mustChangePassword: true, deletedAt: null, profile: { firstName: 'Ada', lastName: 'Lovelace', phone: null, avatarUrl: null, bio: null, organization: null, position: null } });
    prisma.enrollment.count.mockResolvedValue(1);
    const response = await GET(new Request('http://localhost/api/users/7'), context);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ user: { id: 7, groups: ['TEAM_A'], hasLearningHistory: true, mustChangePassword: true, lastLoginAt: '2026-01-03T00:00:00.000Z' } });
    expect(prisma.user.findUnique.mock.calls[0][0].select.passwordHash).toBeUndefined();
});

test('admin-only detail rejects non-admin session responses', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: new Response(null, { status: 403 }) });
    expect((await GET(new Request('http://localhost/api/users/7'), context)).status).toBe(403);
});

/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { loginEvent: { findMany: jest.fn(), count: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/pii', () => ({ hashPiiValue: jest.fn((value) => `keyed-${value.length}-0123456789`) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

beforeEach(() => { jest.clearAllMocks(); requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null }); });

test('login history is admin-only, paged, and masks sensitive event fields', async () => {
    prisma.loginEvent.findMany.mockResolvedValue([{ occurredAt: new Date('2026-01-01'), ipHash: 'a'.repeat(64), userAgent: 'Mozilla/5.0 Chrome/120.0', provider: 'password' }]); prisma.loginEvent.count.mockResolvedValue(1);
    const response = await GET(new Request('http://localhost/api/admin/users/7/logins?page=2&pageSize=10'), { params: Promise.resolve({ id: '7' }) });
    expect(response.status).toBe(200);
    expect(prisma.loginEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10, select: expect.not.objectContaining({ userAgent: false }) }));
    const body = await response.json();
    expect(body.items[0]).toEqual(expect.objectContaining({ networkRef: 'keyed-64-0', userAgentFamily: 'Chrome' }));
    expect(body.items[0]).not.toHaveProperty('ipHash');
    expect(JSON.stringify(body)).not.toContain('aaaaaaaa');
    expect(JSON.stringify(body)).not.toContain('Mozilla/5.0');
});

test('login history refuses a learner response', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: new Response(null, { status: 403 }) });
    expect((await GET(new Request('http://localhost/api/admin/users/7/logins'), { params: Promise.resolve({ id: '7' }) })).status).toBe(403);
});

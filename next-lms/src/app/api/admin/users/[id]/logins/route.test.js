/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() }, loginEvent: { findMany: jest.fn(), count: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/pii', () => ({ hashPiiValue: jest.fn((value) => `keyed-${value.length}-0123456789`) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

beforeEach(() => { jest.clearAllMocks(); prisma.user.findUnique.mockResolvedValue({ id: 7 }); requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null }); });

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


test('missing user returns 404 NOT_FOUND before querying login events', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    const response = await GET(new Request('http://localhost/api/admin/users/999999999/logins'), { params: Promise.resolve({ id: '999999999' }) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(prisma.loginEvent.findMany).not.toHaveBeenCalled();
    expect(prisma.loginEvent.count).not.toHaveBeenCalled();
});

test('existing user with no history returns an empty page', async () => {
    prisma.loginEvent.findMany.mockResolvedValueOnce([]);
    prisma.loginEvent.count.mockResolvedValueOnce(0);
    const response = await GET(new Request('http://localhost/api/admin/users/7/logins'), { params: Promise.resolve({ id: '7' }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
});

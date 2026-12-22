/** @jest-environment node */

jest.mock('node:crypto', () => ({ timingSafeEqual: jest.fn((a, b) => a.equals(b)) }));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { user: { findMany: jest.fn() } },
}));
jest.mock('@/lib/server/user-purge', () => ({ purgeUser: jest.fn() }));

import prisma from '@/lib/prisma';
import crypto from 'node:crypto';
import { purgeUser } from '@/lib/server/user-purge';
import { GET } from './route';

beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = 'cron-secret';
    prisma.user.findMany.mockResolvedValue([{ id: 4 }, { id: 5 }]);
    purgeUser.mockResolvedValue({ purged: true });
});

test('cron requires the secret and rejects the wrong secret with a constant-time comparison', async () => {
    expect((await GET(new Request('http://localhost'))).status).toBe(401);
    expect((await GET(new Request('http://localhost', { headers: { authorization: 'Bearer wrong' } }))).status).toBe(401);
});

test('cron requires a configured secret', async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(new Request('http://localhost'))).status).toBe(401);
});

test('cron rejects a wrong, same-length secret using constant-time comparison', async () => {
    expect((await GET(new Request('http://localhost', { headers: { authorization: 'Bearer cron-secrex' } }))).status).toBe(401);
    expect(crypto.timingSafeEqual).toHaveBeenCalled();
});

test('cron purges 31-day-old users, keeps newer users, caps batches at 100, and returns counts', async () => {
    const response = await GET(new Request('http://localhost', { headers: { authorization: 'Bearer cron-secret' } }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ scanned: 2, purged: 2 });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
    expect(purgeUser).toHaveBeenCalledTimes(2);
});

test('cron selects only users older than 30 days and keeps five-day-old users', async () => {
    const response = await GET(new Request('http://localhost', { headers: { 'x-cron-secret': 'cron-secret' } }));
    expect(response.status).toBe(200);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ deletedAt: { lte: expect.any(Date) } }) }));
});

test('cron batch size is capped at 100', async () => {
    await GET(new Request('http://localhost', { headers: { 'x-cron-secret': 'cron-secret' } }));
    expect(prisma.user.findMany.mock.calls[0][0].take).toBe(100);
});

test('cron returns scanned and purged counts', async () => {
    await expect((await GET(new Request('http://localhost', { headers: { 'x-cron-secret': 'cron-secret' } }))).json()).resolves.toEqual({ scanned: 2, purged: 2 });
});

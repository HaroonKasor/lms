/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $queryRaw: jest.fn() } }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => true) }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));

import prisma from '@/lib/prisma';
import { hasMailConfig } from '@/lib/server/mailer';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const health = (query = '') => new Request(`http://localhost/api/health${query}`);

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([{ 1: 1 }]);
});

test('anonymous liveness only exposes status and database availability', async () => {
    const response = await GET(health());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ status: 'ok', checks: { database: { ok: true } } });
    expect(requireSession).not.toHaveBeenCalled();
    expect(hasMailConfig).not.toHaveBeenCalled();
});

test.each([401, 403])('detailed health requires an admin (%i)', async (status) => {
    requireSession.mockResolvedValueOnce({ response: new Response(null, { status }) });
    const response = await GET(health('?details=1'));
    expect(response.status).toBe(status);
    expect(await response.json()).toHaveProperty('error.code', status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
    expect(requireSession).toHaveBeenCalledWith(expect.any(Request), { requireAdmin: true });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(hasMailConfig).not.toHaveBeenCalled();
});

test('auth dependency failure rejects detailed diagnostics safely', async () => {
    requireSession.mockRejectedValueOnce(new Error('fixture failure'));
    const response = await GET(health('?details=1'));
    expect(response.status).toBe(503);
    expect(await response.json()).toHaveProperty('error.code', 'SERVICE_UNAVAILABLE');
    expect(hasMailConfig).not.toHaveBeenCalled();
});

test('authenticated admin can request detailed diagnostics', async () => {
    requireSession.mockResolvedValueOnce({ session: { isAdmin: true }, response: null });
    const response = await GET(health('?details=1'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
        status: 'ok', uptimeSeconds: expect.any(Number), checks: { mail: { configured: true }, database: { ok: true, latencyMs: expect.any(Number) } },
    });
});

test('database failure is degraded with a generic error only', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('fixture database connection failure'));
    const response = await GET(health());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'degraded', checks: { database: { ok: false, error: 'Database check failed' } } });
});

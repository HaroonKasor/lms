/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $queryRaw: jest.fn() } }));
jest.mock('node:fs/promises', () => ({ access: jest.fn(), constants: { W_OK: 2 } }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { hasMailConfig } from '@/lib/server/mailer';
import { access } from 'node:fs/promises';
import { GET } from './route';

const scan = (value) => {
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, item]) => (/key|secret|password|token|dsn|url/i.test(key) ? [item] : []).concat(scan(item)));
};

describe('admin health', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
        prisma.$queryRaw.mockResolvedValue([{ ok: 1 }]);
        hasMailConfig.mockReturnValue(true);
        access.mockResolvedValue();
    });

    test('is admin-only and exposes statuses rather than secret configuration values', async () => {
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 401 }) });
        expect((await GET(new Request('http://localhost/api/admin/health'))).status).toBe(401);
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 403 }) });
        expect((await GET(new Request('http://localhost/api/admin/health'))).status).toBe(403);
        const response = await GET(new Request('http://localhost/api/admin/health'));
        const body = await response.json();
        expect(response.status).toBe(200);
        expect(scan(body)).toEqual([]);
        expect(body.checks).toEqual(expect.objectContaining({ database: true, mail: true, storage: true }));
    });
});

/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(), update: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(() => Promise.resolve()) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { POST as restore } from './[id]/restore/route';
import { POST as reopen } from './[id]/reopen/route';

const params = (id) => ({ params: Promise.resolve({ id: String(id) }) });
const request = new Request('http://localhost/api/admin/users/8');

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
    prisma.user.update.mockResolvedValue({});
});

test('restore works within the 30-day trash retention window', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 8, deletedAt: new Date(Date.now() - 5 * 86400000), purgedAt: null });
    const response = await restore(request, params(8));
    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ deletedAt: null, status: 'active' }) }));
});

test('restore after purge fails', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 8, deletedAt: new Date(), purgedAt: new Date() });
    expect((await restore(request, params(8))).status).toBe(404);
});

test('admin reopen works and is audited', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 8, status: 'suspended', deletedAt: null, purgedAt: null });
    expect((await reopen(request, params(8))).status).toBe(200);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'REOPEN', entityId: 8 }));
});

test('non-admin reopen is forbidden', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 403 }) });
    expect((await reopen(request, params(8))).status).toBe(403);
});

test.each(['abc', '1.5', '-1'])('QA round 2 F16: reopen with id %s is 404, never a 500', async (id) => {
    const response = await reopen(request, params(id));
    expect(response.status).toBe(404);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
});

test('QA round 2 F16: reopening an ACTIVE account is 409 NOT_REOPENABLE and changes nothing', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 8, status: 'active', deletedAt: null, purgedAt: null });
    const response = await reopen(request, params(8));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('NOT_REOPENABLE');
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

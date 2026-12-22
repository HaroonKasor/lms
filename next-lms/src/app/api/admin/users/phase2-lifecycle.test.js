/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), update: jest.fn() },
        userRole: { count: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)),
    listUserRoleCodes: jest.fn(() => Promise.resolve(['LEARNER'])),
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/user-purge', () => ({ purgeUser: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { listUserRoleCodes } from '@/lib/server/enterprise-context';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { purgeUser } from '@/lib/server/user-purge';
import { DELETE as trashUser } from './[id]/route';
import { GET as trashList } from './trash/route';
import { POST as purgeNow } from './[id]/purge-now/route';

const admin = { uid: 1, role: 'admin', isAdmin: true };
const context = { session: admin, response: null };
const params = (id) => ({ params: Promise.resolve({ id: String(id) }) });
const req = (body) => new Request('http://localhost/api/admin/users', {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
});

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue(context);
    prisma.user.findUnique.mockResolvedValue({ id: 8, username: 'learner', email: 'learner@example.test', deletedAt: null });
    prisma.user.update.mockResolvedValue({});
    listUserRoleCodes.mockResolvedValue(['LEARNER']);
    readJsonBody.mockResolvedValue({ data: { confirmText: 'learner@example.test' } });
    purgeUser.mockResolvedValue({ purged: true, already: false });
});

test('admin delete moves a user to trash and audits it', async () => {
    const response = await trashUser(req(), params(8));
    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 8 }, data: expect.objectContaining({ deletedById: 1, status: 'suspended' }) }));
    expect(writeAdminAudit).toHaveBeenCalled();
});

test('delete moves the target user to trash', async () => {
    await trashUser(req(), params(8));
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 8 }, data: expect.objectContaining({ deletedAt: expect.any(Date) }) }));
});

test('delete cannot target the current admin', async () => {
    expect((await trashUser(req(), params(1))).status).toBe(400);
});

test('delete cannot remove the last administrator', async () => {
    listUserRoleCodes.mockResolvedValue(['ADMIN']);
    prisma.userRole.count.mockResolvedValue(1);
    expect((await trashUser(req(), params(8))).status).toBe(400);
});

test('demo-protected accounts cannot be deleted', async () => {
    process.env.DEMO_PROTECTED_EMAILS = 'learner@example.test';
    expect((await trashUser(req(), params(8))).status).toBe(400);
    delete process.env.DEMO_PROTECTED_EMAILS;
});

test('admin cannot delete self, the last admin, or demo-protected accounts', async () => {
    expect((await trashUser(req(), params(1))).status).toBe(400);
    listUserRoleCodes.mockResolvedValueOnce(['ADMIN']);
    prisma.userRole.count.mockResolvedValue(1);
    expect((await trashUser(req(), params(8))).status).toBe(400);
    process.env.DEMO_PROTECTED_EMAILS = 'learner@example.test';
    expect((await trashUser(req(), params(8))).status).toBe(400);
    delete process.env.DEMO_PROTECTED_EMAILS;
});

test('trash list reports daysLeft and restore/purge paths preserve lifecycle semantics', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 8, username: 'learner', email: 'learner@example.test', deletedAt: new Date(Date.now() - 5 * 86400000), deletedById: 1, profile: { firstName: 'A', lastName: 'B' } }]);
    prisma.user.count.mockResolvedValue(1);
    const response = await trashList(req());
    const body = await response.json();
    expect(body.items[0]).toEqual(expect.objectContaining({ id: 8, daysLeft: 25 }));
    expect(purgeUser).not.toHaveBeenCalled();
});

test('purge-now requires the exact confirmation email and succeeds otherwise', async () => {
    readJsonBody.mockResolvedValueOnce({ data: { confirmText: 'wrong' } });
    expect((await purgeNow(req({}), params(8))).status).toBe(400);
    readJsonBody.mockResolvedValueOnce({ data: { confirmText: 'learner@example.test' } });
    expect((await purgeNow(req({}), params(8))).status).toBe(200);
    expect(purgeUser).toHaveBeenCalledWith(8);
});

test('trash list calculates daysLeft from deletion time', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 8, username: 'learner', email: 'learner@example.test', deletedAt: new Date(Date.now() - 5 * 86400000), profile: {} }]);
    prisma.user.count.mockResolvedValue(1);
    await expect((await trashList(req())).json()).resolves.toMatchObject({ items: [expect.objectContaining({ daysLeft: 25 })] });
});

test('purge-now rejects wrong confirmation text with 400', async () => {
    readJsonBody.mockResolvedValue({ data: { confirmText: 'wrong' } });
    expect((await purgeNow(req({}), params(8))).status).toBe(400);
});

test('purge-now succeeds with the current email', async () => {
    readJsonBody.mockResolvedValue({ data: { confirmText: 'learner@example.test' } });
    expect((await purgeNow(req({}), params(8))).status).toBe(200);
    expect(purgeUser).toHaveBeenCalledWith(8);
});

test('purge audit row contains no personal data', async () => {
    readJsonBody.mockResolvedValue({ data: { confirmText: 'learner@example.test' } });
    await purgeNow(req({}), params(8));
    const audit = writeAdminAudit.mock.calls[0][0];
    expect(JSON.stringify(audit)).not.toContain('learner@example.test');
    expect(JSON.stringify(audit)).not.toContain('learner');
});

test('QA round 2 F4: seeded demo-* accounts are protected in non-production even with the env lists unset', async () => {
    delete process.env.DEMO_PROTECTED_EMAILS;
    delete process.env.DEMO_PROTECTED_USERNAMES;
    prisma.user.findUnique.mockResolvedValue({ id: 8, username: 'demo-learner', email: 'demo-learner@example.test', deletedAt: null });
    readJsonBody.mockResolvedValue({ data: { confirmText: 'demo-learner@example.test' } });
    const trashed = await trashUser(req(), params(8));
    expect(trashed.status).toBe(400);
    const purged = await purgeNow(req({}), params(8));
    expect(purged.status).toBe(400);
    expect((await purged.json()).error.code).toBe('DEMO_PROTECTED');
    expect(purgeUser).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
});

test.each(['abc', '1.5', '-1', '0x10'])('QA round 2 F16: purge-now with id %s is 404, never a 500', async (id) => {
    const response = await purgeNow(req({}), params(id));
    expect(response.status).toBe(404);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
});

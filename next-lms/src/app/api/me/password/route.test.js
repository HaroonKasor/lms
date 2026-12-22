/** @jest-environment node */
// QA round 2 F17: POST /api/me/password accepts exactly { currentPassword, newPassword }.

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn(), update: jest.fn() } } }));
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async () => 'new-hash'), verifyPassword: jest.fn(async () => true) }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/account', () => ({ reissueSessionCookie: jest.fn(async () => null) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/mailer', () => ({ sendPasswordChangedEmail: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { reissueSessionCookie } from '@/lib/server/account';
import { POST } from './route';

const post = (body) => POST(new Request('http://localhost/api/me/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const valid = { currentPassword: 'OldPassw0rd!', newPassword: 'NewPassw0rd!x' };

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ id: 7, passwordHash: 'old-hash', tokenVersion: 1, email: 'l@example.test', username: 'l' });
    prisma.user.update.mockResolvedValue({ tokenVersion: 2 });
});

test.each([
    [{ ...valid, role: 'admin' }], [{ ...valid, isAdmin: true }], [{ ...valid, tokenVersion: 0 }],
])('an extra key %j is refused 400 UNKNOWN_FIELD and nothing changes', async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('UNKNOWN_FIELD');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(reissueSessionCookie).not.toHaveBeenCalled();
});

test('the two documented fields still work, and the session keeps its own role', async () => {
    const response = await post(valid);
    expect(response.status).toBe(200);
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ passwordHash: 'new-hash', passwordSetAt: expect.any(Date), mustChangePassword: false, tokenVersion: { increment: 1 } });
    expect(reissueSessionCookie).toHaveBeenCalledWith(expect.anything(), expect.anything(), { uid: 7, role: 'learner', tokenVersion: 2, mustChangePassword: false });
});

test('a new password equal to the current one is 400 PASSWORD_UNCHANGED and nothing changes (QA round 5 R5-8)', async () => {
    const response = await post({ currentPassword: valid.currentPassword, newPassword: valid.currentPassword });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'PASSWORD_UNCHANGED', field: 'newPassword' } });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(reissueSessionCookie).not.toHaveBeenCalled();
});

test('the same password with the wrong current password is still WRONG_PASSWORD (no hint)', async () => {
    require('@/lib/password').verifyPassword.mockResolvedValueOnce(false);
    const response = await post({ currentPassword: 'Guess1234', newPassword: 'Guess1234' });
    expect((await response.json()).error.code).toBe('WRONG_PASSWORD');
});

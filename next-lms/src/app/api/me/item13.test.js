/** @jest-environment node */
// Item 13: displayName on PATCH /api/me/profile, Google unlink, /api/me/avatar.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn() },
        userProfile: { upsert: jest.fn(async () => ({})), updateMany: jest.fn(async () => ({ count: 1 })) },
        $queryRaw: jest.fn(async () => []),
        $executeRaw: jest.fn(async () => 1),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/user-auth-identities', () => ({
    AUTH_PROVIDER_GOOGLE: 'google',
    getUserAuthProviderMapByUserIds: jest.fn(async () => new Map([[7, ['google']]])),
    removeUserAuthIdentity: jest.fn(async () => 1),
}));
jest.mock('node:fs/promises', () => ({ __esModule: true, default: { mkdir: jest.fn(async () => null), writeFile: jest.fn(async () => null) } }));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { getUserAuthProviderMapByUserIds, removeUserAuthIdentity } from '@/lib/server/user-auth-identities';
import { PATCH as patchProfile } from './profile/route';
import { DELETE as unlinkGoogle } from './auth/google/route';
import { DELETE as deleteAvatar, POST as postAvatar } from './avatar/route';

const USER = { id: 7, username: 'learner', email: 'l@example.test', passwordHash: 'h', emailVerified: true, profile: { firstName: 'มานี', lastName: 'เรียนรู้' }, notificationPreferences: null };
const patch = (body) => patchProfile(new Request('http://localhost/api/me/profile', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const avatar = (bytes, type) => {
    const form = new FormData();
    form.append('file', new File([bytes], 'a', { type }));
    return postAvatar(new Request('http://localhost/api/me/avatar', { method: 'POST', body: form }));
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue(USER);
});

describe('displayName', () => {
    test('a chosen display name is stored and wins over first + last name', async () => {
        prisma.$queryRaw.mockResolvedValue([{ displayName: 'มานี (เล่น)' }]);
        const body = await (await patch({ displayName: '  มานี (เล่น) ' })).json();
        expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual(['มานี (เล่น)', 7]);
        expect(body.profile.displayName).toBe('มานี (เล่น)');
        expect(body.profile.customDisplayName).toBe('มานี (เล่น)');
    });
    test('an empty display name clears it (back to first + last name)', async () => {
        prisma.$queryRaw.mockResolvedValue([{ displayName: null }]);
        const body = await (await patch({ displayName: '' })).json();
        expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([null, 7]);
        expect(body.profile.displayName).toBe('มานี เรียนรู้');
    });
    test.each([[{ displayName: 'x'.repeat(101) }], [{ displayName: 'a\nb' }], [{ displayName: 5 }]])('%j → 400 INVALID_PROFILE', async (body) => {
        const response = await patch(body);
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_PROFILE');
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });
});

describe('Google unlink', () => {
    const unlink = () => unlinkGoogle(new Request('http://localhost/api/me/auth/google', { method: 'DELETE' }));
    test('with a password set, the Google link is removed and audited', async () => {
        const response = await unlink();
        expect(response.status).toBe(200);
        expect(removeUserAuthIdentity).toHaveBeenCalledWith({ userId: 7, provider: 'google' });
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'UNLINK', entity: 'USER_AUTH_IDENTITY' }));
    });
    test('without a password it is refused (would lock the learner out)', async () => {
        prisma.user.findUnique.mockResolvedValue({ ...USER, passwordHash: null });
        const response = await unlink();
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('PASSWORD_REQUIRED');
        expect(removeUserAuthIdentity).not.toHaveBeenCalled();
    });
    test('not linked → 404 NOT_LINKED', async () => {
        getUserAuthProviderMapByUserIds.mockResolvedValueOnce(new Map());
        expect((await (await unlink()).json()).error.code).toBe('NOT_LINKED');
    });
});

describe('/api/me/avatar', () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    test('a real PNG is stored and becomes the avatar', async () => {
        const response = await avatar(PNG, 'image/png');
        expect(response.status).toBe(201);
        expect((await response.json()).avatarUrl).toMatch(/^\/api\/uploads\/image\?file=avatar-7-/);
        expect(prisma.userProfile.upsert).toHaveBeenCalled();
    });
    test.each([
        [Buffer.from('<svg onload=alert(1)>'), 'image/png', 400, 'AVATAR_CONTENT'],
        [Buffer.from('GIF89a......'), 'image/gif', 400, 'AVATAR_TYPE'],
        [Buffer.alloc(5 * 1024 * 1024 + 10), 'image/png', 413, 'AVATAR_TOO_LARGE'],
    ])('rejects %#: %s → %s %s', async (bytes, type, status, code) => {
        const response = await avatar(bytes, type);
        expect(response.status).toBe(status);
        expect((await response.json()).error.code).toBe(code);
        expect(prisma.userProfile.upsert).not.toHaveBeenCalled();
    });
    test('DELETE clears only the caller’s avatar', async () => {
        await deleteAvatar(new Request('http://localhost/api/me/avatar', { method: 'DELETE' }));
        expect(prisma.userProfile.updateMany).toHaveBeenCalledWith({ where: { userId: 7 }, data: { avatarUrl: null } });
    });
});

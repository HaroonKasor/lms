/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(), update: jest.fn() },
        userProfile: { upsert: jest.fn() },
        userNotificationPreference: { findUnique: jest.fn(), upsert: jest.fn() },
        enrollment: { findMany: jest.fn() },
        $queryRaw: jest.fn(async () => []),
        $executeRaw: jest.fn(async () => 1),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));
jest.mock('@/lib/server/user-auth-identities', () => ({ getUserAuthProviderMapByUserIds: jest.fn() }));
jest.mock('@/lib/server/account', () => ({
    profileProjection: jest.fn((user, providers, prefs) => ({
        displayName: [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ') || user.username,
        firstName: user.profile?.firstName || null,
        lastName: user.profile?.lastName || null,
        email: user.email,
        phone: user.profile?.phone || null,
        avatarUrl: user.profile?.avatarUrl || null,
        organization: user.profile?.organization || null,
        position: user.profile?.position || null,
        notificationPrefs: prefs || {},
        authMethods: { password: Boolean(user.passwordHash), google: providers.includes('google') },
        emailVerified: Boolean(user.emailVerified),
        createdAt: user.createdAt || null,
    })),
    reissueSessionCookie: jest.fn(),
}));
jest.mock('@/lib/password', () => ({ verifyPassword: jest.fn(), hashPassword: jest.fn() }));
jest.mock('@/lib/validation/register', () => ({ validateRegisterInput: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ sendPasswordChangedEmail: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/session', () => ({
    SESSION_COOKIE_NAME: 'lms_session',
    getSessionCookieOptions: jest.fn(() => ({ path: '/', httpOnly: true })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { getUserAuthProviderMapByUserIds } from '@/lib/server/user-auth-identities';
import { reissueSessionCookie } from '@/lib/server/account';
import { verifyPassword, hashPassword } from '@/lib/password';
import { validateRegisterInput } from '@/lib/validation/register';
import { sendPasswordChangedEmail } from '@/lib/server/mailer';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { GET as getProfile, PATCH as patchProfile } from './profile/route';
import { POST as changePassword } from './password/route';
import { POST as signOut } from './sign-out-everywhere/route';
import { GET as getPrefs, PUT as putPrefs } from './notification-prefs/route';
import { POST as exportData } from './data-export/route';
import { POST as closeAccount } from './close-account/route';

const session = { uid: 7, role: 'learner', isAdmin: false };
const request = (body) => new Request('http://localhost/api/me', {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
});

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session, response: null });
    takeRateLimitToken.mockReturnValue({ allowed: true, retryAfterSeconds: 4 });
    readJsonBody.mockResolvedValue({ data: {} });
    getUserAuthProviderMapByUserIds.mockResolvedValue(new Map([[7, []]]));
    prisma.user.findUnique.mockResolvedValue({
        id: 7, username: 'me', email: 'me@example.test', passwordHash: 'hash', emailVerified: true,
        profile: { firstName: 'สมชาย', lastName: 'ใจดี', phone: null },
        notificationPreferences: null,
    });
});

test('profile GET returns only the caller profile and never hashes or tokens', async () => {
    const body = await (await getProfile(request())).json();
    expect(body.profile.email).toBe('me@example.test');
    expect(body.profile.displayName).toBe('สมชาย ใจดี');
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|token|reset/i);
});

test('profile PATCH validates lengths, accepts Thai names, ignores no unknown keys, and rejects wrong types', async () => {
    readJsonBody.mockResolvedValueOnce({ data: { firstName: 'นภา', lastName: 'ใจดี' } });
    prisma.userProfile.upsert.mockResolvedValue({});
    expect((await patchProfile(request({ firstName: 'นภา', lastName: 'ใจดี' }))).status).toBe(200);
    readJsonBody.mockResolvedValueOnce({ data: { firstName: 'x'.repeat(101) } });
    expect((await patchProfile(request({ firstName: 'x'.repeat(101) }))).status).toBe(400);
    readJsonBody.mockResolvedValueOnce({ data: { email: 'other@example.test' } });
    expect((await patchProfile(request({ email: 'other@example.test' }))).status).toBe(400);
    readJsonBody.mockResolvedValueOnce({ data: { phone: 123 } });
    expect((await patchProfile(request({ phone: 123 }))).status).toBe(400);
});

test('profile PATCH rate limits account mutations', async () => {
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 9 });
    expect((await patchProfile(request({ firstName: 'A' }))).status).toBe(429);
});

test('profile GET returns only the authenticated user record', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 7, username: 'me', email: 'me@example.test', profile: {}, notificationPreferences: null });
    const body = await (await getProfile(request())).json();
    expect(body.profile.email).toBe('me@example.test');
    expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7 } }));
});

test('profile PATCH returns field codes for length validation', async () => {
    readJsonBody.mockResolvedValue({ data: { phone: 'x'.repeat(21) } });
    const body = await (await patchProfile(request({}))).json();
    expect(body.error).toMatchObject({ code: 'INVALID_PROFILE', field: 'phone' });
});

test('profile PATCH accepts Thai names', async () => {
    readJsonBody.mockResolvedValue({ data: { firstName: 'กานดา', lastName: 'ใจดี' } });
    prisma.userProfile.upsert.mockResolvedValue({});
    expect((await patchProfile(request({}))).status).toBe(200);
});

test('profile PATCH rejects unknown keys instead of changing email', async () => {
    readJsonBody.mockResolvedValue({ data: { email: 'new@example.test' } });
    expect((await patchProfile(request({}))).status).toBe(400);
    expect(prisma.userProfile.upsert).not.toHaveBeenCalled();
});

test('profile PATCH rejects wrong field types with 400', async () => {
    readJsonBody.mockResolvedValue({ data: { firstName: 7 } });
    expect((await patchProfile(request({}))).status).toBe(400);
});

test('password change returns WRONG_PASSWORD for a wrong current password', async () => {
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'wrong', newPassword: 'Valid1234' } });
    verifyPassword.mockResolvedValue(false);
    expect((await changePassword(request({}))).status).toBe(400);
    expect((await changePassword(request({}))).json()).resolves.toMatchObject({ error: { code: 'WRONG_PASSWORD' } });
});

test('password change enforces the registration password policy', async () => {
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'old', newPassword: 'weak' } });
    verifyPassword.mockResolvedValue(true);
    validateRegisterInput.mockReturnValue({ valid: false, error: 'Password must contain both letters and numbers' });
    const response = await changePassword(request({}));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'INVALID_PASSWORD' } });
});

test('password change rate limits and sends a security email while reissuing the bumped version', async () => {
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'old', newPassword: 'Valid1234' } });
    verifyPassword.mockResolvedValue(true);
    validateRegisterInput.mockReturnValue({ valid: true });
    hashPassword.mockResolvedValue('new-hash');
    prisma.user.update.mockResolvedValue({ tokenVersion: 4 });
    const response = await changePassword(request({}));
    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { passwordHash: 'new-hash', passwordSetAt: expect.any(Date), mustChangePassword: false, tokenVersion: { increment: 1 } } }));
    expect(reissueSessionCookie).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ tokenVersion: 4 }));
    expect(sendPasswordChangedEmail).toHaveBeenCalledWith({ to: 'me@example.test', name: 'me' });
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 5 });
    expect((await changePassword(request({}))).status).toBe(429);
});

test('password change sends a security email', async () => {
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'old', newPassword: 'Valid1234' } });
    verifyPassword.mockResolvedValue(true);
    validateRegisterInput.mockReturnValue({ valid: true });
    hashPassword.mockResolvedValue('new-hash');
    prisma.user.update.mockResolvedValue({ tokenVersion: 4 });
    await changePassword(request({}));
    expect(sendPasswordChangedEmail).toHaveBeenCalled();
});

test('password change bumps tokenVersion and reissues the cookie', async () => {
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'old', newPassword: 'Valid1234' } });
    verifyPassword.mockResolvedValue(true);
    validateRegisterInput.mockReturnValue({ valid: true });
    hashPassword.mockResolvedValue('new-hash');
    prisma.user.update.mockResolvedValue({ tokenVersion: 8 });
    await changePassword(request({}));
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tokenVersion: { increment: 1 } }) }));
    expect(reissueSessionCookie).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ tokenVersion: 8 }));
});

test('Google-only password users receive NO_PASSWORD_SET', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 7, passwordHash: null });
    readJsonBody.mockResolvedValue({ data: { currentPassword: 'old', newPassword: 'Valid1234' } });
    const response = await changePassword(request({}));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'NO_PASSWORD_SET' } });
});

test('sign out everywhere bumps the version and clears the session cookie', async () => {
    prisma.user.update.mockResolvedValue({});
    const response = await signOut(request());
    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { tokenVersion: { increment: 1 } } });
    expect(response.headers.get('set-cookie')).toContain('lms_session=');
});

test('notification preferences GET supplies defaults and PUT requires strict booleans', async () => {
    prisma.userNotificationPreference.findUnique.mockResolvedValue(null);
    await expect((await getPrefs(request())).json()).resolves.toEqual({
        prefs: { courseReminders: true, certificateIssued: true, newCourseAnnouncements: true },
    });

    readJsonBody.mockResolvedValue({ data: { courseReminders: true, certificateIssued: false, newCourseAnnouncements: true } });
    prisma.userNotificationPreference.upsert.mockResolvedValue({ courseReminders: true, certificateIssued: false, newCourseAnnouncements: true });
    expect((await putPrefs(request({}))).status).toBe(200);
    readJsonBody.mockResolvedValue({ data: { courseReminders: 'yes' } });
    expect((await putPrefs(request({}))).status).toBe(400);
});

test('notification preference PUT rejects unknown keys', async () => {
    readJsonBody.mockResolvedValue({ data: { unexpected: true } });
    expect((await putPrefs(request({}))).status).toBe(400);
});

test('notification preference PUT writes only documented fields', async () => {
    readJsonBody.mockResolvedValue({ data: { courseReminders: true, certificateIssued: true, newCourseAnnouncements: false } });
    prisma.userNotificationPreference.upsert.mockResolvedValue({ courseReminders: true, certificateIssued: true, newCourseAnnouncements: false });
    expect((await putPrefs(request({}))).status).toBe(200);
    expect(prisma.userNotificationPreference.upsert.mock.calls[0][0].create).not.toHaveProperty('unexpected');
});

test('data export contains only the caller sections, excludes secrets, and writes one audit row', async () => {
    prisma.user.findUnique.mockResolvedValue({
        username: 'me', email: 'me@example.test', emailVerified: true, passwordHash: 'secret',
        profile: { firstName: 'Me' }, notificationPreferences: { courseReminders: true },
        questionnaireResponses: [], learnerNotes: [{ id: 1, note: 'private' }],
    });

    prisma.enrollment.findMany.mockResolvedValue([{ id: 3, userId: 7, quiz_attempts: [{ id: 4, score: 90 }] }]);
    const response = await exportData(request());
    const body = await response.json();
    expect(body).toEqual(expect.objectContaining({ profile: expect.any(Object), enrollments: expect.any(Array), questionnaireResponses: expect.any(Array), notes: expect.any(Array) }));
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|secret|reset|token/i);
    expect(writeAdminAudit).toHaveBeenCalledTimes(1);
});

test('data export includes documented learner-owned sections', async () => {
    prisma.user.findUnique.mockResolvedValue({ username: 'me', email: 'me@example.test', profile: {}, notificationPreferences: {}, questionnaireResponses: [], learnerNotes: [] });
    prisma.enrollment.findMany.mockResolvedValue([{ learning_progress: [], quiz_attempts: [], certificates: [], course_reviews: [] }]);
    const body = await (await exportData(request())).json();
    expect(body).toEqual(expect.objectContaining({ profile: expect.anything(), enrollments: expect.anything(), questionnaireResponses: expect.anything(), notes: expect.anything(), notificationPrefs: expect.anything() }));
    expect(body.enrollments[0]).toEqual(expect.objectContaining({ learning_progress: expect.anything(), quiz_attempts: expect.anything(), certificates: expect.anything(), course_reviews: expect.anything() }));
});

test('data export is rate limited', async () => {
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await exportData(request())).status).toBe(429);
});

test('close account validates password or the documented Google confirmation and clears the cookie', async () => {
    readJsonBody.mockResolvedValue({ data: { password: 'wrong' } });
    verifyPassword.mockResolvedValue(false);
    expect((await closeAccount(request({}))).status).toBe(400);
    prisma.user.findUnique.mockResolvedValue({ id: 7, passwordHash: null });
    readJsonBody.mockResolvedValue({ data: { confirmText: 'ปิดบัญชี' } });
    expect((await closeAccount(request({}))).status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'closed', tokenVersion: { increment: 1 } } }));
    expect(writeAdminAudit).toHaveBeenCalled();
});

test('password close-account rejects a wrong password with 400', async () => {
    readJsonBody.mockResolvedValue({ data: { password: 'bad' } });
    verifyPassword.mockResolvedValue(false);
    expect((await closeAccount(request({}))).status).toBe(400);
});

test('Google-only close-account requires the typed phrase', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 7, passwordHash: null });
    readJsonBody.mockResolvedValue({ data: { confirmText: 'wrong' } });
    expect((await closeAccount(request({}))).status).toBe(400);
});

test('close-account increments tokenVersion and clears the cookie', async () => {
    readJsonBody.mockResolvedValue({ data: { password: 'old' } });
    verifyPassword.mockResolvedValue(true);
    const response = await closeAccount(request({}));
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tokenVersion: { increment: 1 } }) }));
    expect(response.headers.get('set-cookie')).toContain('lms_session=');
});

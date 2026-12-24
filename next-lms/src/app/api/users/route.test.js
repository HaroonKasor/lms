/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn() }, userRole: { findMany: jest.fn(), count: jest.fn(), deleteMany: jest.fn() }, userProfile: { upsert: jest.fn() }, enrollment: { count: jest.fn() }, $transaction: jest.fn() } }));
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async () => 'hash') }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn(async (request) => ({ data: await request.json() })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1), ensureOrgUser: jest.fn(), ensureUserRole: jest.fn(), getUserDisplayName: jest.fn((u) => u.username), listUserRoleCodes: jest.fn(async () => ['ADMIN']), mapRoleCodesToSessionRole: jest.fn(() => 'admin') }));
jest.mock('@/lib/server/user-group-membership-db', () => ({ deleteUserGroups: jest.fn(), getUserGroupMapByUserIds: jest.fn(async () => new Map()), setUserGroups: jest.fn() }));
jest.mock('@/lib/server/group-directory-db', () => ({ getDefaultGroupCodeByRoleFromDb: jest.fn(async () => 'LEARNER'), getGroupMapByCodesFromDb: jest.fn(async () => new Map()) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/demo-protection', () => ({ isDemoProtectedUser: jest.fn(() => false) }));
jest.mock('@/lib/server/user-auth-identities', () => ({ getUserAuthProviderMapByUserIds: jest.fn(async () => new Map()) }));
jest.mock('@/lib/server/password-reset', () => ({ createPasswordResetToken: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => false), sendPasswordResetEmail: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { isDemoProtectedUser } from '@/lib/server/demo-protection';
import { GET, PATCH, POST, PUT } from './route';

const admin = { uid: 1, user: { username: 'admin', email: 'admin@example.test' } };
const request = (method, url, body) => new Request(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => { jest.clearAllMocks(); requireSession.mockResolvedValue({ session: admin, response: null }); prisma.$transaction.mockImplementation(async (work) => work(prisma)); });

test('access matrix rejects anonymous users', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }) });
    expect((await GET(request('GET', 'http://localhost/api/users'))).status).toBe(401);
});

test('create enforces the shared 8-character letters-and-digits policy before writing', async () => {
    const response = await POST(request('POST', 'http://localhost/api/users', { username: 'learner1', email: 'learner@example.test', password: 'short' }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_PASSWORD');
    expect(prisma.user.create).not.toHaveBeenCalled();
});

test('GET excludes trash and exposes real login timestamps without password hashes', async () => {
    const active = { id: 2n, username: 'learner', email: 'l@example.test', emailVerified: true, status: 'active', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-02'), lastLoginAt: new Date('2026-01-03'), mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null };
    prisma.user.findMany.mockResolvedValue([active]); prisma.userRole.findMany.mockResolvedValue([]);
    const json = await (await GET(request('GET', 'http://localhost/api/users'))).json();
    expect(json).toHaveLength(1); expect(json[0]).toMatchObject({ id: 2, deletedAt: null, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }); expect(JSON.stringify(json)).not.toMatch(/passwordHash|password_hash/i);
    expect(prisma.user.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, purgedAt: null });
});

test('closed accounts cannot be reopened through a partial PUT', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 2n, username: 'closed', email: 'closed@example.test', emailVerified: true, status: 'closed', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null });
    const response = await PUT(request('PUT', 'http://localhost/api/users?id=2', { status: 'active' }));
    expect(response.status).toBe(409); expect((await response.json()).error.code).toBe('CLOSED_REOPEN_REQUIRES_ROUTE'); expect(prisma.user.update).not.toHaveBeenCalled();
});

test('GET applies role and group filters before database paging', async () => {
    prisma.user.findMany.mockResolvedValue([]); prisma.user.count.mockResolvedValue(0); prisma.userRole.findMany.mockResolvedValue([]);
    require('@/lib/server/group-directory-db').getGroupMapByCodesFromDb.mockResolvedValue(new Map([['LEARNER', { id: 4 }]]));
    const response = await GET(request('GET', 'http://localhost/api/users?page=2&pageSize=10&role=learner&group=LEARNER'));
    expect(response.status).toBe(200);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
    expect(prisma.user.count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ organization_users: expect.any(Object) }) }));
    await expect(response.json()).resolves.toMatchObject({ page: 2, pageSize: 10, total: 0 });
});

test('PUT keeps omitted phone and avatar fields and can set the force-password flag', async () => {
    const target = { id: 2n, username: 'learner', email: 'l@example.test', emailVerified: true, status: 'active', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: { firstName: 'A', lastName: 'B', phone: '0812345678', avatarUrl: 'avatar.png' } };
    prisma.user.findUnique.mockResolvedValue(target); prisma.user.update.mockResolvedValue(target); prisma.userRole.findMany.mockResolvedValue([]);
    const enterprise = require('@/lib/server/enterprise-context'); enterprise.listUserRoleCodes.mockResolvedValue(['LEARNER']);
    const response = await PUT(request('PUT', 'http://localhost/api/users?id=2', { fullName: 'New Name', mustChangePassword: true }));
    expect(response.status).toBe(200);
    expect(prisma.userProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.not.objectContaining({ phone: expect.anything(), avatarUrl: expect.anything() }) }));
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mustChangePassword: true }) }));
});

test('PUT blocks self-suspension, self-demotion, and demo-account edits', async () => {
    const target = { id: 1n, username: 'admin', email: 'admin@example.test', emailVerified: true, status: 'active', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null };
    prisma.user.findUnique.mockResolvedValue(target);
    const enterprise = require('@/lib/server/enterprise-context'); enterprise.listUserRoleCodes.mockResolvedValue(['ADMIN']);
    expect((await PUT(request('PUT', 'http://localhost/api/users?id=1', { status: 'suspended' }))).status).toBe(400);
    expect((await PUT(request('PUT', 'http://localhost/api/users?id=1', { role: 'learner' }))).status).toBe(400);
    isDemoProtectedUser.mockReturnValueOnce(true);
    expect((await PUT(request('PUT', 'http://localhost/api/users?id=1', { fullName: 'Nope' }))).status).toBe(403);
});

test('POST creates a verified admin-vouched account', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 3n, username: 'new-user', email: 'new@example.test', emailVerified: true, status: 'active', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null });
    const response = await POST(request('POST', 'http://localhost/api/users', { username: 'new-user', email: 'new@example.test', password: 'abc12345' }));
    expect(response.status).toBe(200);
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ emailVerified: true }) }));
});

describe('QA round 4 (R4-3, R4-4, R4-5, R4-7)', () => {
    const fresh = (patch = {}) => ({ id: 2n, username: 'learner', email: 'l@example.test', emailVerified: true, status: 'active', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null, ...patch });
    const create = (body) => POST(request('POST', 'http://localhost/api/users', { username: 'new-user', email: 'new@example.test', password: 'abc12345', ...body }));
    const update = (body) => PUT(request('PUT', 'http://localhost/api/users?id=2', body));
    const codeOf = async (response) => (await response.json()).error?.code;
    beforeEach(() => {
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.user.create.mockResolvedValue(fresh({ id: 3n }));
        prisma.user.findUnique.mockResolvedValue(fresh()); prisma.user.update.mockResolvedValue(fresh()); prisma.userRole.findMany.mockResolvedValue([]);
        require('@/lib/server/enterprise-context').listUserRoleCodes.mockResolvedValue(['LEARNER']);
    });

    test.each([
        ['email is an object', { email: { $ne: '' } }, 'INVALID_EMAIL'],
        ['email has no domain', { email: 'not-an-email' }, 'INVALID_EMAIL'],
        ['username is a number', { username: 12345 }, 'INVALID_USERNAME'],
        ['username has a space', { username: 'two words' }, 'INVALID_USERNAME'],
        ['username is too long', { username: 'u'.repeat(31) }, 'INVALID_USERNAME'],
        ['username has markup', { username: '<b>x</b>' }, 'INVALID_USERNAME'],
    ])('POST: %s is 400 and nothing is written', async (_label, body, code) => {
        const response = await create(body);
        expect(response.status).toBe(400);
        expect(await codeOf(response)).toBe(code);
        expect(prisma.user.create).not.toHaveBeenCalled();
    });

    test('POST: a unique-constraint race is 409 USER_EXISTS, never 500', async () => {
        prisma.user.create.mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
        const response = await create({});
        expect(response.status).toBe(409);
        expect(await codeOf(response)).toBe('USER_EXISTS');
    });

    test.each(['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'https://evil.example/x.png', '/api/uploads/image?file=../../etc/passwd', 42])('POST/PUT: avatar %p is 400 INVALID_AVATAR', async (avatar) => {
        const created = await create({ avatar });
        expect(created.status).toBe(400); expect(await codeOf(created)).toBe('INVALID_AVATAR');
        const updated = await update({ avatar });
        expect(updated.status).toBe(400); expect(await codeOf(updated)).toBe('INVALID_AVATAR');
        expect(prisma.user.create).not.toHaveBeenCalled(); expect(prisma.user.update).not.toHaveBeenCalled();
    });

    test('POST/PUT: our own upload URL and null are accepted as avatars', async () => {
        expect((await create({ avatar: '/api/uploads/image?file=avatar-1.png' })).status).toBe(200);
        expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ profile: expect.objectContaining({ create: expect.objectContaining({ avatarUrl: '/api/uploads/image?file=avatar-1.png' }) }) }) }));
        expect((await update({ avatar: null })).status).toBe(200);
        expect(prisma.userProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ avatarUrl: null }) }));
    });

    test('PUT: an email or username taken by someone else is 409 USER_EXISTS', async () => {
        prisma.user.findFirst.mockResolvedValueOnce({ id: 5n });
        const response = await update({ email: 'taken@example.test' });
        expect(response.status).toBe(409);
        expect(await codeOf(response)).toBe('USER_EXISTS');
        expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { not: 2 }, OR: [{ username: 'learner' }, { email: 'taken@example.test' }] } }));
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    test('PUT: a bad email type is 400, not 500', async () => {
        const response = await update({ email: ['a@b.c'] });
        expect(response.status).toBe(400); expect(await codeOf(response)).toBe('INVALID_EMAIL');
    });

    test('PUT: a role change or a status change ends the target sessions; a name change does not', async () => {
        await update({ role: 'instructor' });
        expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({ tokenVersion: { increment: 1 } });
        prisma.user.update.mockClear();
        await update({ status: 'suspended' });
        expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({ status: 'suspended', tokenVersion: { increment: 1 } });
        prisma.user.update.mockClear();
        await update({ fullName: 'Same Role' });
        expect(prisma.user.update.mock.calls[0][0].data).not.toHaveProperty('tokenVersion');
    });

    test('PATCH: an admin password reset ends the target sessions', async () => {
        const response = await PATCH(request('PATCH', 'http://localhost/api/users?id=2', { password: 'abc12345', mustChangePassword: true }));
        expect(response.status).toBe(200);
        expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 2 }, data: expect.objectContaining({ mustChangePassword: true, tokenVersion: { increment: 1 } }) }));
    });

    test('GET: an unknown status is 400 INVALID_STATUS', async () => {
        const response = await GET(request('GET', 'http://localhost/api/users?status=deleted'));
        expect(response.status).toBe(400);
        expect(await codeOf(response)).toBe('INVALID_STATUS');
        expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    test('GET: % and _ in q are searched literally', async () => {
        prisma.user.findMany.mockResolvedValue([]); prisma.user.count.mockResolvedValue(0);
        expect((await GET(request('GET', 'http://localhost/api/users?q=' + encodeURIComponent('50%_off')))).status).toBe(200);
        const where = JSON.stringify(prisma.user.findMany.mock.calls[0][0].where);
        expect(where).toContain(JSON.stringify('50\\%\\_off').slice(1, -1));
        expect(where).not.toContain('"contains":"50%_off"');
    });
});

test.each(['evil', 'root', 'ADMIN OR 1=1', 'user'])('GET with an unknown role filter %p is 400 INVALID_ROLE (QA round 5 R5-11)', async (role) => {
    const response = await GET(request('GET', 'http://localhost/api/users?role=' + encodeURIComponent(role)));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'INVALID_ROLE', field: 'role' } });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
});

test.each(['learner', 'INSTRUCTOR', 'Admin'])('GET with a known role filter %p still lists', async (role) => {
    prisma.user.findMany.mockResolvedValue([]); prisma.user.count.mockResolvedValue(0); prisma.userRole.findMany.mockResolvedValue([]);
    expect((await GET(request('GET', 'http://localhost/api/users?role=' + role))).status).toBe(200);
});

// P7-BUG-002: parallel POSTs deadlocked in the membership write (InnoDB gap lock
// from a delete over an empty range) and answered 500. Deadlocks now retry,
// and one that keeps failing is a coded 409, never a 500.
describe('P7-BUG-002 parallel create', () => {
    const newUser = { id: 3n, username: 'qa-bf-race', email: 'qa-bf-race@example.test', emailVerified: true, status: 'active', createdAt: new Date(), updatedAt: new Date(), lastLoginAt: null, mustChangePassword: false, deletedAt: null, purgedAt: null, profile: null };
    const body = { username: 'qa-bf-race', email: 'qa-bf-race@example.test', password: 'abc12345' };
    const deadlock = () => Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' });

    test('a deadlocked create is retried and succeeds', async () => {
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.user.create.mockResolvedValue(newUser);
        prisma.$transaction.mockRejectedValueOnce(deadlock()).mockImplementation(async (work) => work(prisma));
        const response = await POST(request('POST', 'http://localhost/api/users', body));
        expect(response.status).toBe(200);
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    });

    test('a deadlock that keeps failing is 409 USER_CREATE_BUSY, and nothing is audited', async () => {
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.$transaction.mockRejectedValue(deadlock());
        const response = await POST(request('POST', 'http://localhost/api/users', body));
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('USER_CREATE_BUSY');
        expect(require('@/lib/server/admin-audit').writeAdminAudit).not.toHaveBeenCalled();
    });

    test('4 parallel creates with distinct names all answer 200', async () => {
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.user.create.mockImplementation(async ({ data }) => ({ ...newUser, username: data.username, email: data.email }));
        let calls = 0;
        prisma.$transaction.mockImplementation(async (work) => { calls += 1; if (calls % 2 === 0) throw deadlock(); return work(prisma); });
        const responses = await Promise.all([0, 1, 2, 3].map((i) => POST(request('POST', 'http://localhost/api/users', { ...body, username: `qa-bf-race-${i}`, email: `qa-bf-race-${i}@example.test` }))));
        expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    });
});


test('GET normalizes the trash filter and returns deletedAt for trashed users', async () => {
    const deletedAt = new Date('2026-01-03');
    prisma.user.findMany.mockResolvedValueOnce([{ id: 2n, username: 'qa-cxa-trash', status: 'suspended', deletedAt }]);
    prisma.user.count.mockResolvedValueOnce(1);
    prisma.userRole.findMany.mockResolvedValueOnce([]);
    const response = await GET(request('GET', 'http://localhost/api/users?status=TRASH&page=1&pageSize=10'));
    expect(response.status).toBe(200);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { deletedAt: { not: null }, purgedAt: null }, take: 10 }));
    expect(await response.json()).toMatchObject({ total: 1, items: [{ deletedAt: deletedAt.toISOString() }] });
});

test('POST rejects a password that is not a string', async () => {
    const response = await POST(request('POST', 'http://localhost/api/users', { username: 'qa-cxa-types', email: 'qa-cxa-types@example.test', password: ['letters123'] }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'INVALID_PASSWORD' } });
    expect(prisma.user.create).not.toHaveBeenCalled();
});

describe('invitation URL configuration', () => {
    const previous = { APP_URL: process.env.APP_URL, NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL };
    const mailer = require('@/lib/server/mailer');
    const reset = require('@/lib/server/password-reset');
    const inviteRequest = () => new Request('http://attacker.example.test/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json', host: 'attacker.example.test', 'x-forwarded-host': 'forwarded.example.test' },
        body: JSON.stringify({ username: 'invite-fixture', email: 'invite@example.test', invite: true }),
    });

    beforeEach(() => {
        delete process.env.APP_URL;
        delete process.env.NEXT_PUBLIC_APP_URL;
        mailer.hasMailConfig.mockReturnValue(true);
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.user.create.mockResolvedValue({ id: 9n, username: 'invite-fixture', email: 'invite@example.test', status: 'active' });
        reset.createPasswordResetToken.mockResolvedValue({ token: 'mock-reset-token' });
    });

    afterEach(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        mailer.hasMailConfig.mockReturnValue(false);
    });

    test('ignores request and forwarded host in the email link', async () => {
        process.env.APP_URL = 'https://lms.example.test';
        process.env.NEXT_PUBLIC_APP_URL = 'https://secondary.example.test';
        const response = await POST(inviteRequest());
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ invitationSent: true });
        expect(mailer.sendPasswordResetEmail).toHaveBeenCalledWith(expect.objectContaining({
            resetUrl: 'https://lms.example.test/reset-password?token=mock-reset-token',
        }));
    });

    test.each([undefined, 'invalid URL', 'ftp://lms.example.test', 'https://fixture@lms.example.test'])('missing or invalid configuration fails before account creation or token issuance (%s)', async (configured) => {
        if (configured !== undefined) process.env.APP_URL = configured;
        const response = await POST(inviteRequest());
        expect(response.status).toBe(503);
        expect(await response.json()).toHaveProperty('error.code', 'INTERNAL_ERROR');
        expect(prisma.user.create).not.toHaveBeenCalled();
        expect(reset.createPasswordResetToken).not.toHaveBeenCalled();
        expect(mailer.sendPasswordResetEmail).not.toHaveBeenCalled();
    });
});

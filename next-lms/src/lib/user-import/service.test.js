/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: {
            findMany: jest.fn(),
            findFirst: jest.fn(),
            create: jest.fn(),
        },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async () => 'unusable-hash') }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    ensureOrgUser: jest.fn(async () => null),
    ensureUserRole: jest.fn(async () => null),
}));
jest.mock('@/lib/server/group-directory-db', () => ({
    listGroupsFromDb: jest.fn(async () => ({
        groups: [{ name: 'Learner', code: 'LEARNER', isActive: true }],
    })),
}));
jest.mock('@/lib/server/user-group-membership-db', () => ({ setUserGroups: jest.fn(async () => []) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/password-reset', () => ({
    createPasswordResetToken: jest.fn(async () => ({ token: 'secret-token' })),
}));
jest.mock('@/lib/server/mailer', () => ({
    hasMailConfig: jest.fn(() => true),
    sendPasswordResetEmail: jest.fn(async () => null),
}));

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { createPasswordResetToken } from '@/lib/server/password-reset';
import { hasMailConfig, sendPasswordResetEmail } from '@/lib/server/mailer';
import { ensureOrgUser, ensureUserRole } from '@/lib/server/enterprise-context';
import { setUserGroups } from '@/lib/server/user-group-membership-db';
import { confirmImport, getErrorCsv, previewImport } from './service';
import { clearImportStore, createImport } from './store';

function csvFile(text) {
    return new File([new TextEncoder().encode(text)], 'users.csv', { type: 'text/csv' });
}

function request() {
    return new Request('http://localhost:3000/api/admin/users/import/abc/confirm', { method: 'POST' });
}

beforeEach(() => {
    jest.replaceProperty(process, 'env', {
        ...process.env,
        APP_URL: 'https://lms.example.test',
        NEXT_PUBLIC_APP_URL: 'https://fallback.example.test',
        PASSWORD_RESET_BASE_URL: 'https://legacy.example.test',
    });
    jest.clearAllMocks();
    hasMailConfig.mockReturnValue(true);
    clearImportStore();
    prisma.user.findMany.mockResolvedValue([]);
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 101n, username: 'user01', email: 'a@example.com' });
    prisma.$transaction.mockImplementation(async (callback) => callback({
        user: {
            findFirst: prisma.user.findFirst,
            create: prisma.user.create,
        },
        learningAsset: {
            findFirst: jest.fn().mockResolvedValue(null),
            create: jest.fn(),
            update: jest.fn(),
            deleteMany: jest.fn(),
        },
    }));
});

afterEach(() => jest.restoreAllMocks());

function forgedRequest() {
    return new NextRequest('https://attacker.example.test/api/admin/users/import/abc/confirm', {
        method: 'POST',
        headers: {
            host: 'forged-host.example.test',
            'x-forwarded-host': 'forged-forwarded.example.test',
        },
    });
}

test.each([
    ['APP_URL', 'https://lms.example.test'],
    ['NEXT_PUBLIC_APP_URL', 'https://fallback.example.test'],
])('invitation links use configured %s despite forged request hosts', async (source, expectedOrigin) => {
    if (source === 'NEXT_PUBLIC_APP_URL') delete process.env.APP_URL;
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, forgedRequest(), true);
    expect(result.invitationsSent).toBe(1);
    const url = new URL(sendPasswordResetEmail.mock.calls[0][0].resetUrl);
    expect(url.origin).toBe(expectedOrigin);
    expect(url.pathname).toBe('/reset-password');
    expect(url.searchParams.has('token')).toBe(true);
});

test.each(['request headers only', 'legacy reset URL', 'invalid APP_URL'])('missing valid configured origin (%s) rejects before side effects and permits retry', async (scenario) => {
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    if (scenario !== 'legacy reset URL') delete process.env.PASSWORD_RESET_BASE_URL;
    if (scenario === 'invalid APP_URL') process.env.APP_URL = 'ftp://invalid.example.test';
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    await expect(confirmImport(preview.importId, 7, forgedRequest(), true))
        .rejects.toMatchObject({ status: 503, code: 'INTERNAL_ERROR', message: expect.any(String) });
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(createPasswordResetToken).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    process.env.APP_URL = 'https://lms.example.test';
    await expect(confirmImport(preview.importId, 7, forgedRequest(), true))
        .resolves.toMatchObject({ imported: 1, invitationsSent: 1 });
});

test('confirm creates only valid rows', async () => {
    const preview = await previewImport(csvFile(
        'username,full_name,email\nuser01,หนึ่ง,a@example.com\nx!,ผิด,b@example.com\n',
    ), 7);
    const result = await confirmImport(preview.importId, 7, request(), false);
    expect(result.imported).toBe(1);
    expect(result.skipped).toHaveLength(0);
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
    expect(ensureOrgUser).toHaveBeenCalledTimes(1);
    expect(ensureUserRole).toHaveBeenCalledTimes(1);
    expect(setUserGroups).toHaveBeenCalledTimes(1);
});

test('confirm revalidation skips a duplicate created after preview', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    prisma.user.findFirst.mockResolvedValueOnce({ id: 99n });
    const result = await confirmImport(preview.importId, 7, request(), false);
    expect(result.imported).toBe(0);
    expect(result.skipped).toEqual([expect.objectContaining({
        line: 2,
        username: 'user01',
        reason: expect.stringContaining('มีอยู่แล้ว'),
    })]);
});

test('second confirm returns the stored summary with ALREADY_IMPORTED', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const first = await confirmImport(preview.importId, 7, request(), false);
    await expect(confirmImport(preview.importId, 7, request(), false))
        .rejects.toMatchObject({ status: 409, code: 'ALREADY_IMPORTED', details: { summary: first } });
});

test('mailer failure is counted and import still succeeds', async () => {
    sendPasswordResetEmail.mockRejectedValueOnce(new Error('SMTP down'));
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, request(), true);
    expect(result.imported).toBe(1);
    expect(result.invitationsSent).toBe(0);
    expect(result.invitationsFailed).toBe(1);
});

test('sendInvitations false sends nothing even without an app origin', async () => {
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, request(), false);
    expect(result.invitationsSent).toBe(0);
    expect(result.invitationsFailed).toBe(0);
    expect(createPasswordResetToken).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
});

test('mail disabled permits importing without an app origin while counting undelivered invitations', async () => {
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    hasMailConfig.mockReturnValue(false);
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, forgedRequest(), true);
    expect(result).toMatchObject({ imported: 1, invitationsSent: 0, invitationsFailed: 1 });
    expect(createPasswordResetToken).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
});

test('mail enabled needs no app origin if all rows are invalid', async () => {
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    const preview = await previewImport(csvFile('username,full_name,email\nx!,ผิด,b@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, forgedRequest(), true);
    expect(result).toMatchObject({ imported: 0, invitationsSent: 0, invitationsFailed: 0 });
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
});

test('confirm writes exactly one audit entry without emails', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    await confirmImport(preview.importId, 7, request(), false);
    expect(writeAdminAudit).toHaveBeenCalledTimes(1);
    const auditText = JSON.stringify(writeAdminAudit.mock.calls[0][0]);
    expect(auditText).not.toContain('@example.com');
    expect(auditText).not.toContain('user01');
});

test('confirm counts unconfigured mail as failed without crashing', async () => {
    hasMailConfig.mockReturnValue(false);
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, request(), true);
    expect(result).toMatchObject({ imported: 1, invitationsSent: 0, invitationsFailed: 1 });
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
});

test('another admin cannot use or fetch an import', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    expect(() => getErrorCsv(preview.importId, 8))
        .toThrow(expect.objectContaining({ code: 'IMPORT_NOT_FOUND' }));
    await expect(confirmImport(preview.importId, 8, request(), false))
        .rejects.toMatchObject({ status: 404, code: 'IMPORT_NOT_FOUND' });
});

test('confirm response data contains no password hash, token, or reset link', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const result = await confirmImport(preview.importId, 7, request(), false);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toMatch(/passwordHash|unusable-hash|secret-token|reset-password|token/i);
});

test('stored import data does not expose secrets through an error report', () => {
    const importId = createImport({
        adminId: 7,
        fileName: 'x.csv',
        rows: [{
            line: 2,
            username: 'user01',
            fullName: 'ชื่อ',
            email: 'a@example.com',
            role: 'learner',
            group: '',
            status: 'ERROR',
            messages: [{ code: 'INVALID_EMAIL', message: 'อีเมลไม่ถูกต้อง' }],
            passwordHash: 'secret-hash',
            token: 'secret-token',
            resetUrl: 'http://localhost/reset-password?token=secret-token',
        }],
        totals: { rows: 1, valid: 0, errors: 1, warnings: 0 },
    });
    const output = getErrorCsv(importId, 7);
    expect(output).not.toMatch(/passwordHash|secret-hash|secret-token|reset-password/i);
});

test('QA round 2 F9: parallel confirms are claimed atomically: one import, the rest 409 ALREADY_IMPORTED', async () => {
    const preview = await previewImport(csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\n'), 7);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => confirmImport(preview.importId, 7, request(), false)));
    const ok = results.filter((result) => result.status === 'fulfilled');
    const refused = results.filter((result) => result.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(4);
    for (const result of refused) expect(result.reason).toMatchObject({ status: 409, code: 'ALREADY_IMPORTED' });
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
});

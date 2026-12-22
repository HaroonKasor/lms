/** @jest-environment node */
// QA round 2 regressions for the shared server helpers (F3, F4, F8, F10, F11, F13).

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { emailVerificationToken: { create: jest.fn(), updateMany: jest.fn() } },
}));

import prisma from '@/lib/prisma';
import { isRetryableTransactionError, withDeadlockRetry } from './db-retry';
import { issueVerificationToken } from './email-verification';
import { isDemoProtectedUser } from './demo-protection';
import { likeLiteral } from './like';
import { DEFAULT_JSON_MAX_BYTES, readJsonBody, readMultipartForm } from './request-validation';
import { isMaintenanceExemptPath } from '@/lib/maintenance';

const noSleep = { sleep: async () => {} };

describe('F3/F8 withDeadlockRetry', () => {
    test('retries P2034 / deadlock errors a bounded number of times, then rethrows', async () => {
        const deadlock = Object.assign(new Error('Deadlock found when trying to get lock'), { code: 'P2010' });
        const conflict = Object.assign(new Error('write conflict'), { code: 'P2034' });
        let calls = 0;
        await expect(withDeadlockRetry(async () => { calls += 1; if (calls < 3) throw calls === 1 ? deadlock : conflict; return 'ok'; }, noSleep)).resolves.toBe('ok');
        expect(calls).toBe(3);

        calls = 0;
        await expect(withDeadlockRetry(async () => { calls += 1; throw conflict; }, { attempts: 4, ...noSleep })).rejects.toBe(conflict);
        expect(calls).toBe(4);
    });

    test('does not retry other errors', async () => {
        const unique = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        let calls = 0;
        await expect(withDeadlockRetry(async () => { calls += 1; throw unique; }, noSleep)).rejects.toBe(unique);
        expect(calls).toBe(1);
        expect(isRetryableTransactionError(unique)).toBe(false);
        expect(isRetryableTransactionError({ message: 'Lock wait timeout exceeded' })).toBe(true);
        expect(isRetryableTransactionError({ cause: { code: 'ER_LOCK_DEADLOCK' } })).toBe(true);
    });
});

describe('F3 issueVerificationToken', () => {
    test('creates the new token first, then supersedes only OLDER unused tokens (no transaction)', async () => {
        prisma.emailVerificationToken.create.mockResolvedValue({ id: 41n });
        prisma.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
        const { token } = await issueVerificationToken(7n);
        expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
        expect(prisma.emailVerificationToken.create.mock.invocationCallOrder[0]).toBeLessThan(prisma.emailVerificationToken.updateMany.mock.invocationCallOrder[0]);
        expect(prisma.emailVerificationToken.create.mock.calls[0][0].data.tokenHash).not.toBe(token);
        expect(prisma.emailVerificationToken.updateMany).toHaveBeenCalledWith({ where: { userId: 7n, usedAt: null, id: { lt: 41n } }, data: { usedAt: expect.any(Date) } });
    });
});

describe('F4 isDemoProtectedUser', () => {
    test('non-production protects seeded demo-* accounts even with the env lists unset', () => {
        const env = { NODE_ENV: 'development' };
        expect(isDemoProtectedUser({ username: 'demo-learner', email: 'x@example.test' }, env)).toBe(true);
        expect(isDemoProtectedUser({ username: 'demo-admin' }, env)).toBe(true);
        expect(isDemoProtectedUser({ username: 'qa-user' }, env)).toBe(false);
        expect(isDemoProtectedUser({ username: 'mydemo-learner' }, env)).toBe(false);
    });

    test('production is env-driven only', () => {
        expect(isDemoProtectedUser({ username: 'demo-learner' }, { NODE_ENV: 'production' })).toBe(false);
        expect(isDemoProtectedUser({ username: 'Demo-Learner' }, { NODE_ENV: 'production', DEMO_PROTECTED_USERNAMES: 'demo-learner, demo-admin' })).toBe(true);
        expect(isDemoProtectedUser({ username: 'someone', email: 'Boss@Example.test' }, { NODE_ENV: 'production', DEMO_PROTECTED_EMAILS: 'boss@example.test' })).toBe(true);
    });
});

describe('F13 likeLiteral', () => {
    test('escapes LIKE wildcards and the escape character', () => {
        expect(likeLiteral('50%_off')).toBe('50\\%\\_off');
        expect(likeLiteral('a\\b')).toBe('a\\\\b');
        expect(likeLiteral('ใบประกาศ')).toBe('ใบประกาศ');
        expect(likeLiteral(null)).toBe('');
    });
});

describe('F10 body size caps', () => {
    const jsonRequest = (body, headers = {}) => new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

    test('JSON over the default 64 KB cap is 413 PAYLOAD_TOO_LARGE before parsing', async () => {
        const big = JSON.stringify({ text: 'x'.repeat(DEFAULT_JSON_MAX_BYTES) });
        const { data, response } = await readJsonBody(jsonRequest(big));
        expect(data).toBeNull();
        expect(response.status).toBe(413);
        expect((await response.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    test('a streamed body without Content-Length is counted while reading', async () => {
        const chunk = new TextEncoder().encode('x'.repeat(16 * 1024));
        let sent = 0;
        const stream = new ReadableStream({ pull(controller) { if (sent >= 10) controller.close(); else { sent += 1; controller.enqueue(chunk); } } });
        const request = new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' });
        const { response } = await readJsonBody(request);
        expect(response.status).toBe(413);
        expect(sent).toBeLessThan(10);
    });

    test('a lying Content-Length is refused up front, and a per-route cap can raise the limit', async () => {
        const { response } = await readJsonBody({ headers: new Headers({ 'content-type': 'application/json', 'content-length': String(10 * 1024 * 1024) }) });
        expect(response.status).toBe(413);
        const ok = await readJsonBody(jsonRequest(JSON.stringify({ text: 'x'.repeat(70 * 1024) })), { maxBytes: 1024 * 1024 });
        expect(ok.response).toBeNull();
        expect(ok.data.text).toHaveLength(70 * 1024);
    });

    test('multipart is size-checked while streaming; a small form still parses', async () => {
        const form = new FormData();
        form.append('file', new File([new Uint8Array(200 * 1024)], 'a.bin'));
        const tooBig = await readMultipartForm(new Request('http://localhost/x', { method: 'POST', body: form }), 100 * 1024);
        expect(tooBig.response.status).toBe(413);
        const small = new FormData();
        small.append('name', 'ok');
        const parsed = await readMultipartForm(new Request('http://localhost/x', { method: 'POST', body: small }), 100 * 1024);
        expect(parsed.response).toBeNull();
        expect(parsed.form.get('name')).toBe('ok');
    });
});

describe('F11 maintenance exemption', () => {
    test.each(['/api/courses/53.0', '/api/x.png', '/api/auth/register.js', '/courses/53.0', '/admin-dashboard/users.x', '/api'])('%s is NOT exempt', (path) => {
        expect(isMaintenanceExemptPath(path)).toBe(false);
    });
    test.each(['/images/logo.png', '/favicon.ico', '/_next/static/chunk.js', '/robots.txt', '/api/health', '/login', '/maintenance'])('%s stays exempt', (path) => {
        expect(isMaintenanceExemptPath(path)).toBe(true);
    });
});

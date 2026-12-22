/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { importAdminContext, importAdminOnlyContext } from './access';

const request = new Request('http://localhost/api/admin/users/import');

beforeEach(() => {
    jest.clearAllMocks();
    takeRateLimitToken.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
});

test('anonymous access returns 401', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await importAdminContext(request, 'preview')).response.status).toBe(401);
});

test('learner access returns 403', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner', isAdmin: false }, response: null });
    expect((await importAdminContext(request, 'preview')).response.status).toBe(403);
});

test('instructor access returns 403', async () => {
    requireSession.mockResolvedValue({ session: { uid: 2, role: 'instructor', isAdmin: false }, response: null });
    expect((await importAdminContext(request, 'preview')).response.status).toBe(403);
});

test('admin access returns OK', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'admin', isAdmin: true }, response: null });
    expect((await importAdminContext(request, 'preview')).response).toBeNull();
});

test('template access applies the same anonymous denial', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await importAdminOnlyContext(request)).response.status).toBe(401);
});

test('template access denies a learner', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner', isAdmin: false }, response: null });
    expect((await importAdminOnlyContext(request)).response.status).toBe(403);
});

test('template access denies an instructor', async () => {
    requireSession.mockResolvedValue({ session: { uid: 2, role: 'instructor', isAdmin: false }, response: null });
    expect((await importAdminOnlyContext(request)).response.status).toBe(403);
});

test('preview rate limit blocks the 11th preview', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'admin', isAdmin: true }, response: null });
    let calls = 0;
    takeRateLimitToken.mockImplementation(() => {
        calls += 1;
        return { allowed: calls <= 10, retryAfterSeconds: 600 };
    });
    for (let index = 0; index < 10; index += 1) {
        expect((await importAdminContext(request, 'preview')).response).toBeNull();
    }
    expect((await importAdminContext(request, 'preview')).response.status).toBe(429);
    expect(calls).toBe(11);
    expect(takeRateLimitToken).toHaveBeenCalledWith(expect.objectContaining({ maxAttempts: 10 }));
});

test('confirm rate limit blocks the 6th confirm', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'admin', isAdmin: true }, response: null });
    let calls = 0;
    takeRateLimitToken.mockImplementation(() => {
        calls += 1;
        return { allowed: calls <= 5, retryAfterSeconds: 600 };
    });
    for (let index = 0; index < 5; index += 1) {
        expect((await importAdminContext(request, 'confirm')).response).toBeNull();
    }
    expect((await importAdminContext(request, 'confirm')).response.status).toBe(429);
    expect(calls).toBe(6);
    expect(takeRateLimitToken).toHaveBeenCalledWith(expect.objectContaining({ maxAttempts: 5 }));
});

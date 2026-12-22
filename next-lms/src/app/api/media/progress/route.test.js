/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $transaction: jest.fn(async (work) => work({})), $executeRaw: jest.fn(async () => 1) } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/media/access', () => ({ findActiveMediaEnrollment: jest.fn(async () => ({ allowed: true, reason: null })), isPrivileged: jest.fn(() => false) }));
jest.mock('@/lib/media/completion', () => ({ completeBoundCourse: jest.fn() }));
jest.mock('@/lib/media/service', () => ({
    updateProgress: jest.fn(async () => ({
        progress: { id: 1, userId: 7, mediaCourseId: 2, mediaItemId: 4, watchedSeconds: 30, maxPositionSec: 31, completed: false, updatedAt: new Date() },
        courseCompleted: false, courseProgressPercent: 25, creditedSeconds: 15,
    })),
}));

import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { findActiveMediaEnrollment } from '@/lib/media/access';
import { updateProgress } from '@/lib/media/service';
import { POST } from './route';

const post = (body) => POST(new Request('http://localhost/api/media/progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const valid = { mediaCourseId: 2, mediaItemId: 4, position: 31, watchedDelta: 15 };

beforeEach(() => jest.clearAllMocks());

test('answers the documented shape only (no user or row ids)', async () => {
    const response = await post(valid);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
        progress: { mediaItemId: 4, watchedSeconds: 30, maxPositionSec: 31, completed: false },
        courseCompleted: false,
        courseProgressPercent: 25,
    });
});

test('is rate limited per user (12/min) with Retry-After, before any work', async () => {
    takeRateLimitToken.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 42 });
    const response = await post(valid);
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('42');
    expect((await response.json()).error.code).toBe('RATE_LIMITED');
    expect(takeRateLimitToken).toHaveBeenCalledWith({ key: 'media-progress:7', windowMs: 60_000, maxAttempts: 12 });
    expect(updateProgress).not.toHaveBeenCalled();
});

test.each([
    ['PENDING_APPROVAL'], ['LEARN_WINDOW_EXPIRED'], ['LEARN_WINDOW_NOT_STARTED'], ['NOT_ENROLLED'],
])('no active enrolment (%s) → 403 and nothing is saved', async (reason) => {
    findActiveMediaEnrollment.mockResolvedValueOnce({ allowed: false, reason });
    const response = await post({ ...valid, courseId: 46 });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe(reason === 'NOT_ENROLLED' ? 'FORBIDDEN' : reason);
    expect(findActiveMediaEnrollment).toHaveBeenCalledWith({ userId: 7, mediaCourseId: 2, courseId: 46 });
    expect(updateProgress).not.toHaveBeenCalled();
});

test.each([
    [{ ...valid, watchedDelta: -1 }], [{ ...valid, position: 'x' }], [{ ...valid, position: -5 }], [{ ...valid, mediaItemId: 'abc' }],
])('bad input %o → 400', async (body) => {
    expect((await post(body)).status).toBe(400);
});

test('an unexpected failure hides its message', async () => {
    updateProgress.mockRejectedValueOnce(Object.assign(new Error('Invalid `prisma.mediaProgress.upsert()` invocation: secret detail'), { code: 'P2002' }));
    const response = await post(valid);
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toMatch(/prisma|secret/);
});

test.each([
    [{ mediaCourseId: '6' }], [{ mediaItemId: '4' }], [{ courseId: '46' }], [{ mediaCourseId: [2] }], [{ mediaItemId: true }],
])('QA round 2 F17: non-number id %j is 400 INVALID_ID before any access check or write', async (patch) => {
    const response = await post({ ...valid, ...patch });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_ID');
    expect(findActiveMediaEnrollment).not.toHaveBeenCalled();
    expect(updateProgress).not.toHaveBeenCalled();
});

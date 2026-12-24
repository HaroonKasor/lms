/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { mediaCourse: { findUnique: jest.fn() }, enrollment: { findFirst: jest.fn() }, $transaction: jest.fn(async (work) => work({})), $executeRaw: jest.fn(async () => 1) } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));
jest.mock('@/lib/media/completion', () => ({ completeBoundCourse: jest.fn() }));
jest.mock('@/lib/media/service', () => ({
    updateProgress: jest.fn(async () => ({
        progress: { id: 1, userId: 7, mediaCourseId: 2, mediaItemId: 4, watchedSeconds: 30, maxPositionSec: 31, completed: false, updatedAt: new Date() },
        courseCompleted: false, courseProgressPercent: 25, creditedSeconds: 15,
    })),
}));

import prisma from '@/lib/prisma';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { requireSession } from '@/lib/server/auth';
import { updateProgress } from '@/lib/media/service';
import { completeBoundCourse } from '@/lib/media/completion';
import { POST } from './route';

const post = (body) => POST(new Request('http://localhost/api/media/progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const valid = { mediaCourseId: 2, mediaItemId: 4, position: 31, watchedDelta: 15 };
const enrollment = { id: 9, courseId: 46, status: 'in_progress', courses: { mediaCourseId: 2 } };
const tx = {
    enrollment: { findFirst: jest.fn(), findUnique: jest.fn() },
    $queryRaw: jest.fn(),
};

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValue({ id: 2, createdById: 8 });
    prisma.enrollment.findFirst.mockResolvedValue(enrollment);
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    tx.enrollment.findFirst.mockResolvedValue(enrollment);
    tx.enrollment.findUnique.mockResolvedValue(enrollment);
    tx.$queryRaw.mockResolvedValue([enrollment]);
});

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
    ['PENDING_APPROVAL', { status: 'pending' }],
    ['LEARN_WINDOW_EXPIRED', { status: 'in_progress', learningEndAt: new Date('2000-01-01') }],
    ['LEARN_WINDOW_NOT_STARTED', { status: 'in_progress', learningStartAt: new Date('2999-01-01') }],
    ['FORBIDDEN', null],
])('no active enrolment (%s) → 403 and nothing is saved', async (reason, enrollment) => {
    if (reason === 'PENDING_APPROVAL' || !enrollment) {
        prisma.enrollment.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(enrollment);
    } else {
        prisma.enrollment.findFirst.mockResolvedValueOnce(enrollment);
    }
    const response = await post({ ...valid, courseId: 46 });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe(reason);
    expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 7, courses: { mediaCourseId: 2, id: 46 } }) }));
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
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.findUnique).not.toHaveBeenCalled();
    expect(updateProgress).not.toHaveBeenCalled();
});
test.each([
    { learningEnd: new Date('2000-01-01') },
    { learningStart: new Date('2999-01-01') },
])('an approved learner cannot post progress outside the media course window (%o)', async (window) => {
    prisma.mediaCourse.findUnique.mockResolvedValueOnce({ id: 2, ...window });
    const response = await post(valid);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('NOT_AVAILABLE');
    expect(updateProgress).not.toHaveBeenCalled();
});

test('an unrelated instructor cannot submit progress for another media course', async () => {
    prisma.enrollment.findFirst.mockResolvedValue(null);
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'instructor', isAdmin: false }, response: null });
    const response = await post(valid);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(updateProgress).not.toHaveBeenCalled();
});

test('an instructor enrolled as a learner may submit progress inside the window', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'instructor', isAdmin: false }, response: null });
    expect((await post(valid)).status).toBe(200);
    expect(prisma.enrollment.findFirst).toHaveBeenCalled();
    expect(updateProgress).toHaveBeenCalled();
});

test('the instructor owner may submit progress inside the window', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'instructor', isAdmin: false }, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValueOnce({ id: 2, createdById: 7 });
    expect((await post(valid)).status).toBe(200);
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});

test('a permitted progress save credits only the session user and the server-credited delta', async () => {
    expect((await post(valid)).status).toBe(200);
    expect(prisma.$executeRaw.mock.calls[0].slice(1, 3)).toEqual([7, expect.any(String)]);
    expect(prisma.$executeRaw.mock.calls[0][3]).toBe(15);
});

test('invalid progress returns a coded Thai error before the transaction', async () => {
    const response = await post({ ...valid, position: -1 });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
        error: { code: 'INVALID_PROGRESS', message: expect.stringMatching(/[\u0E00-\u0E7F]/) },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('the media transaction locks the enrollment before the beacon writes and reuses it for completion', async () => {
    updateProgress.mockResolvedValueOnce({ progress: { mediaItemId: 4 }, courseCompleted: true, creditedSeconds: 0 });
    expect((await post(valid)).status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(updateProgress.mock.invocationCallOrder[0]);
    expect(completeBoundCourse).toHaveBeenCalledWith(expect.objectContaining({ lockedEnrollment: enrollment }), tx);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
});

test.each([{ status: 'enrolled', courses: { mediaCourseId: 2, compatAutoApprove: false } }, { learningEndAt: new Date(0) }])('a staff preview with an ineligible enrollment cannot accrue credit (%j)', async (state) => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'instructor', isAdmin: false }, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValueOnce({ id: 2, createdById: 7 });
    tx.enrollment.findFirst.mockResolvedValueOnce({ ...enrollment, ...state });
    updateProgress.mockResolvedValueOnce({ progress: { mediaItemId: 4 }, courseCompleted: false, creditedSeconds: 0 });
    expect((await post(valid)).status).toBe(200);
    expect(updateProgress).toHaveBeenCalledWith(expect.objectContaining({ lockedEnrollment: null }), tx);
    expect(completeBoundCourse).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('same-enrollment beacons time out before opening a transaction and another learner can write', async () => {
    jest.useFakeTimers();
    let release;
    let entered;
    const held = new Promise((resolve) => { release = resolve; });
    const writing = new Promise((resolve) => { entered = resolve; });
    updateProgress.mockImplementationOnce(async () => {
        entered();
        await held;
        return { progress: { mediaItemId: 4 }, creditedSeconds: 0 };
    });
    const first = post(valid);
    try {
        await writing;
        const waiting = post({ ...valid, courseId: 46 });
        requireSession.mockResolvedValueOnce({ session: { uid: 8, role: 'learner' } });
        expect((await post(valid)).status).toBe(200);
        await jest.advanceTimersByTimeAsync(2000);
        const busy = await waiting;
        expect(busy.status).toBe(409);
        expect((await busy.json()).error.code).toBe('PROGRESS_BUSY');
        expect(prisma.mediaCourse.findUnique).toHaveBeenCalledTimes(2);
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    } finally {
        release();
        await first;
        jest.useRealTimers();
    }
    expect((await post(valid)).status).toBe(200);
});

test('a transient database conflict retries the entire media transaction', async () => {
    updateProgress.mockRejectedValueOnce({ code: 'P2034' });
    expect((await post(valid)).status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
});

test.each([
    [{ code: 'P2034' }, 409, 'PROGRESS_BUSY', 3],
    [{ code: 'P2024' }, 503, 'SERVICE_UNAVAILABLE', 1],
    [{ code: 'P2028', message: 'Transaction expired' }, 503, 'SERVICE_UNAVAILABLE', 1],
])('media progress maps database failure %j to %d', async (error, status, code, tries) => {
    prisma.$transaction.mockImplementation(async () => { throw error; });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await post(valid);
        expect(response.status).toBe(status);
        expect((await response.json()).error.code).toBe(code);
        if (status === 503) expect(response.headers.get('Retry-After')).toBe('1');
        expect(prisma.$transaction).toHaveBeenCalledTimes(tries);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    } finally {
        log.mockRestore();
    }
});

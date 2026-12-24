/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $transaction: jest.fn(), $executeRaw: jest.fn(), learningTimeDaily: { findMany: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/media/access', () => ({
    ...jest.requireActual('@/lib/media/access'),
    requireMediaCourseAccess: jest.fn(async () => undefined),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/media/completion', () => ({ completeBoundCourse: jest.fn() }));
jest.mock('@/lib/media/service', () => ({ updateProgress: jest.fn(async () => ({ progress: { mediaItemId: 1, watchedSeconds: 12, maxPositionSec: 30, completed: false }, courseCompleted: false, courseProgressPercent: 10, creditedSeconds: 12 })) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { updateProgress } from '@/lib/media/service';
import { bangkokDay, creditLearningTime, readLearningTime, FIRST_CREDIT_SEC, MAX_CREDIT_PER_REQUEST_SEC } from './learning-time';
import { GET as getLearningTime } from '@/app/api/me/learning-time/route';
import { POST as postProgress } from '@/app/api/media/progress/route';

const sqlOf = (call) => call[0].join('?');
const valuesOf = (call) => call.slice(1);

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    prisma.$executeRaw.mockResolvedValue(1);
});

describe('bangkokDay', () => {
    test('uses UTC+7 calendar days', () => {
        expect(bangkokDay(new Date('2026-11-13T16:59:59Z'))).toBe('2026-11-13');
        expect(bangkokDay(new Date('2026-11-13T17:00:00Z'))).toBe('2026-11-14');
    });
});

describe('creditLearningTime', () => {
    test('one atomic upsert, bounded by elapsed wall-clock time and per-request cap', async () => {
        await creditLearningTime(prisma, { userId: 7, watchedDelta: 15.4, now: new Date('2026-11-14T03:00:00Z') });
        const call = prisma.$executeRaw.mock.calls[0];
        expect(sqlOf(call)).toMatch(/INSERT INTO learning_time_daily/);
        expect(sqlOf(call)).toMatch(/ON DUPLICATE KEY UPDATE\s+seconds = seconds \+ LEAST\(\?, GREATEST\(0, TIMESTAMPDIFF\(SECOND, last_credit_at, NOW\(\)\)\)\),\s+last_credit_at = NOW\(\)/);
        expect(valuesOf(call)).toEqual([7, '2026-11-14', 15, 15]);
    });

    test('an inflated delta is capped; the first credit of a day is capped lower', async () => {
        await creditLearningTime(prisma, { userId: 7, watchedDelta: 1e9 });
        const [, , first, perRequest] = valuesOf(prisma.$executeRaw.mock.calls[0]);
        expect(first).toBe(FIRST_CREDIT_SEC);
        expect(perRequest).toBe(MAX_CREDIT_PER_REQUEST_SEC);
    });

    test.each([0, -5, 'abc', null, Number.NaN])('nothing is written for delta %p', async (watchedDelta) => {
        await expect(creditLearningTime(prisma, { userId: 7, watchedDelta })).resolves.toBe(0);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });
});

describe('readLearningTime', () => {
    test('zero-fills the last N Bangkok days, oldest first', async () => {
        prisma.learningTimeDaily.findMany.mockResolvedValue([
            { day: new Date('2026-11-14T00:00:00Z'), seconds: 125 },
            { day: new Date('2026-11-12T00:00:00Z'), seconds: 600 },
        ]);
        const result = await readLearningTime(prisma, { userId: 7, days: 3, now: new Date('2026-11-14T03:00:00Z') });
        expect(result).toEqual({
            timezone: 'Asia/Bangkok',
            source: 'media_playback',
            days: [
                { date: '2026-11-12', seconds: 600, minutes: 10 },
                { date: '2026-11-13', seconds: 0, minutes: 0 },
                { date: '2026-11-14', seconds: 125, minutes: 2 },
            ],
            totalSeconds: 725,
            totalMinutes: 12,
        });
        expect(prisma.learningTimeDaily.findMany.mock.calls[0][0].where.userId).toBe(7);
    });
});

describe('GET /api/me/learning-time', () => {
    test.each(['0', '32', 'abc', '7.5', '-1'])('days=%p is 400 INVALID_DAYS', async (days) => {
        const response = await getLearningTime(new Request(`http://localhost/api/me/learning-time?days=${days}`));
        expect(response.status).toBe(400);
        expect((await response.json()).error).toMatchObject({ code: 'INVALID_DAYS', field: 'days' });
    });

    test('defaults to 7 days of the caller only', async () => {
        prisma.learningTimeDaily.findMany.mockResolvedValue([]);
        const body = await (await getLearningTime(new Request('http://localhost/api/me/learning-time'))).json();
        expect(body.days).toHaveLength(7);
        expect(prisma.learningTimeDaily.findMany.mock.calls[0][0].where.userId).toBe(7);
    });
});

describe('POST /api/media/progress credits learning time', () => {
    const lockedState = { status: 'in_progress', progressPercent: 10, completedAt: null };
    const enrollment = { ...lockedState, id: 21, userId: 7, courseId: 46, courses: { mediaCourseId: 5 } };
    const tx = {
        enrollment: {
            findFirst: jest.fn(async () => enrollment),
            findUnique: jest.fn(async () => enrollment),
        },
        $queryRaw: jest.fn(async () => [lockedState]),
    };

    beforeEach(() => {
        prisma.$transaction.mockImplementation(async (work) => work(tx));
    });

    const post = (body) => postProgress(new Request('http://localhost/api/media/progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

    test('a saved progress credits the delta for the session user', async () => {
        const response = await post({ mediaCourseId: 5, mediaItemId: 1, position: 30, watchedDelta: 15 });
        expect(response.status).toBe(200);
        expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
        expect(sqlOf(tx.$queryRaw.mock.calls[0])).toContain('FOR UPDATE');
        expect(valuesOf(tx.$queryRaw.mock.calls[0])).toEqual([enrollment.id]);
        expect(updateProgress).toHaveBeenCalledWith(expect.objectContaining({ lockedEnrollment: enrollment }), tx);
        expect(valuesOf(prisma.$executeRaw.mock.calls[0])[0]).toBe(7);
        // The server-credited seconds (12), not the claimed watchedDelta (15).
        expect(valuesOf(prisma.$executeRaw.mock.calls[0])[2]).toBe(12);
    });

    test('a failed credit never fails the progress save', async () => {
        prisma.$executeRaw.mockRejectedValueOnce(new Error('table missing'));
        const response = await post({ mediaCourseId: 5, mediaItemId: 1, position: 30, watchedDelta: 15 });
        expect(response.status).toBe(200);
        expect((await response.json()).progress).toMatchObject({ mediaItemId: 1, watchedSeconds: 12 });
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
        expect(updateProgress.mock.invocationCallOrder[0]).toBeLessThan(prisma.$executeRaw.mock.invocationCallOrder[0]);
    });
});

/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { enrollment: { findMany: jest.fn() }, mediaProgress: { findMany: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';
import { RESULTS_ENROLLMENT_SELECT } from '@/lib/server/my-results';

const media = {
    id: 60n, courseId: 54n, status: 'completed', progressPercent: '100', startedAt: new Date('2026-11-01T00:00:00Z'), completedAt: new Date('2026-11-12T00:00:00Z'), lastActivityAt: null,
    courses: { id: 54n, title: 'การนำเสนอ', estimatedMinutes: 40, mediaCourseId: 5n, mediaCourse: { items: [{ mediaItemId: 1n, mediaItem: { durationSec: 240 } }, { mediaItemId: 2n, mediaItem: { durationSec: 60 } }] } },
    learning_progress: [], quiz_attempts: [],
};
const section = {
    id: 61n, courseId: 50n, status: 'in_progress', progressPercent: '55', startedAt: new Date('2026-11-05T00:00:00Z'), completedAt: null, lastActivityAt: null,
    courses: { id: 50n, title: 'Excel', estimatedMinutes: 90, mediaCourseId: null, mediaCourse: null },
    learning_progress: [{ sectionId: 1n, scoreRaw: '0', scoreScaled: null, success: false, currentTime: 600 }, { sectionId: 2n, scoreRaw: '80', scoreScaled: null, success: true, currentTime: 300 }],
    quiz_attempts: [{ score: '60', passed: false }, { score: '75', passed: true }],
};
const rejected = {
    id: 62n, courseId: 47n, status: 'rejected', progressPercent: '0', startedAt: null, completedAt: null, lastActivityAt: null,
    courses: { id: 47n, title: 'PDPA', estimatedMinutes: 60, mediaCourseId: null, mediaCourse: null }, learning_progress: [], quiz_attempts: [],
};

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    prisma.enrollment.findMany.mockResolvedValue([media, section, rejected]);
    // clip 1 reported far beyond 2x its length: capped at 480 s
    prisma.mediaProgress.findMany.mockResolvedValue([{ mediaCourseId: 5n, mediaItemId: 1n, watchedSeconds: 99999 }, { mediaCourseId: 5n, mediaItemId: 2n, watchedSeconds: 60 }]);
});

test('one call returns status, progress, score, minutes and completion per course', async () => {
    const body = await (await GET(new Request('http://localhost/api/me/results'))).json();
    expect(body.courses).toEqual([
        expect.objectContaining({ courseId: 54, status: 'COMPLETED', progressPercent: 100, scorePercent: null, studyMinutes: 9, studyMinutesSource: 'media_playback', completedAt: '2026-11-12T00:00:00.000Z', isMedia: true }),
        expect.objectContaining({ courseId: 50, status: 'LEARNING', progressPercent: 55, scorePercent: 75, passed: true, studyMinutes: 15, studyMinutesSource: 'lesson_position', completedAt: null }),
        expect.objectContaining({ courseId: 47, status: 'REJECTED', progressPercent: 0, studyMinutes: null, studyMinutesSource: null }),
    ]);
    expect(body.totals).toEqual({ courses: 3, completed: 1, inProgress: 1, studyMinutes: 24, studyMinutesComplete: false });
});

test('reads only the caller rows with select allowlists (no users, no emails)', async () => {
    await GET(new Request('http://localhost/api/me/results'));
    const query = prisma.enrollment.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ userId: 7, organization_id: 1 });
    expect(query.select).toBe(RESULTS_ENROLLMENT_SELECT);
    expect(prisma.mediaProgress.findMany.mock.calls[0][0].where).toEqual({ userId: 7, mediaCourseId: { in: [5n] } });
    expect(JSON.stringify(RESULTS_ENROLLMENT_SELECT)).not.toMatch(/users|email|password|hash|organization_users/i);
    const body = JSON.stringify(await (await GET(new Request('http://localhost/api/me/results'))).json());
    expect(body).not.toMatch(/email|username/i);
});

test('no media courses → no playback query; database errors are a coded 500', async () => {
    prisma.enrollment.findMany.mockResolvedValueOnce([section]);
    await GET(new Request('http://localhost/api/me/results'));
    expect(prisma.mediaProgress.findMany).not.toHaveBeenCalled();
    prisma.enrollment.findMany.mockRejectedValueOnce(new Error('down'));
    const failed = await GET(new Request('http://localhost/api/me/results'));
    expect(failed.status).toBe(500);
    expect((await failed.json()).error.code).toBe('INTERNAL_ERROR');
});

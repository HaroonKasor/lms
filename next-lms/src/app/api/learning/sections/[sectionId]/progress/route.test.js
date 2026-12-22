/** @jest-environment node */
// POST /api/learning/sections/:id/progress (QA round 2 F1 follow-up): access,
// strict input, server-credited completion, course recompute, gated certificate.

jest.mock('@/lib/prisma', () => {
    const db = {
        section: { findUnique: jest.fn(), findMany: jest.fn() },
        // findUnique: the certificate governing read (null = legacy course, P7-BUG-004).
        enrollment: { findFirst: jest.fn(), update: jest.fn(async () => ({})), findUnique: jest.fn(async () => null) },
        // count: the content gate before a completion (security review M5).
        learningProgress: { create: jest.fn(async () => ({ id: 1 })), findMany: jest.fn(), count: jest.fn(async ({ where }) => where.sectionId.in.length) },
        quizAttempt: { count: jest.fn(async () => 0) },
        quiz: { count: jest.fn(async () => 0) },
        course: { findUnique: jest.fn() },
        bookProgress: { findUnique: jest.fn(async () => null) },
        user: { findUnique: jest.fn(async () => ({ id: 7, username: 'learner', profile: { firstName: 'ผู้', lastName: 'เรียน' } })) },
        $queryRaw: jest.fn(),
        $executeRaw: jest.fn(),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
}));
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn(async () => null), createAdminNotification: jest.fn(async () => null) }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn(async () => ({ pending: true })) }));

import prisma from '@/lib/prisma';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { issueLegacyAutoCertificate } from '@/lib/course-authoring/certificates';
import { POST } from './route';

const SECTION = { id: 46n, courseId: 46n, sectionType: 'lesson', isActive: true, asset: { assetType: 'video', metadataJson: { provider: 'youtube', durationSec: 600 } }, course: { id: 46n, mediaCourseId: null } };
const ENROLLMENT = { id: 21n, userId: 7n, courseId: 46n, status: 'in_progress', progressPercent: 0, startedAt: new Date(), completedAt: null, learningStartAt: null, learningEndAt: null, cohorts: null };
const COURSE = { id: 46n, title: 'คอร์ส', hasCertificate: true, certificateMode: 'auto', organization_id: 1n };

const beacon = (body, id = '46') => POST(new Request(`http://localhost/api/learning/sections/${id}/progress`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}), { params: Promise.resolve({ sectionId: id }) });

let row;
beforeEach(() => {
    jest.clearAllMocks();
    row = { id: 900n, sectionId: 46n, status: 'in_progress', watchedSeconds: 0, trackedPositionSec: 0, trackedDurationSec: null, lastBeaconAt: null };
    prisma.section.findUnique.mockResolvedValue(SECTION);
    prisma.section.findMany.mockResolvedValue([{ id: 46n, sectionType: 'lesson', asset: SECTION.asset }]);
    prisma.enrollment.findFirst.mockResolvedValue({ ...ENROLLMENT });
    prisma.course.findUnique.mockResolvedValue(COURSE);
    prisma.quiz.count.mockResolvedValue(0);
    prisma.$queryRaw.mockImplementation(async () => [row]);
    // The CAS update: apply the values the route computed to the fake row.
    prisma.$executeRaw.mockImplementation(async (strings, ...values) => {
        const sql = strings.join('?');
        if (!sql.includes('UPDATE learning_progress')) return 0;
        const [watched, position, duration, beaconAt, status] = values;
        const expected = values[values.length - 1];
        const current = row.lastBeaconAt;
        const same = (current === null && expected === null) || (current && expected && current.getTime() === expected.getTime());
        if (!same) return 0;
        row = { ...row, watchedSeconds: watched, trackedPositionSec: position, trackedDurationSec: duration, lastBeaconAt: beaconAt, status };
        return 1;
    });
    prisma.learningProgress.findMany.mockImplementation(async () => [{ sectionId: 46n, status: row.status }]);
});

describe('access and input', () => {
    test.each([
        [null, 403, 'NOT_ENROLLED'],
        [{ ...ENROLLMENT, learningEndAt: new Date(Date.now() - 86400000) }, 403, 'LEARN_WINDOW_EXPIRED'],
        [{ ...ENROLLMENT, learningStartAt: new Date(Date.now() + 86400000) }, 403, 'LEARN_WINDOW_NOT_STARTED'],
    ])('enrolment %#: %s %s and nothing is written', async (enrollment, status, code) => {
        prisma.enrollment.findFirst.mockResolvedValue(enrollment);
        const response = await beacon({ watchedDelta: 15 });
        expect(response.status).toBe(status);
        expect((await response.json()).error.code).toBe(code);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    test.each([
        [{ watchedDelta: '15' }, 'watchedDelta'],
        [{ watchedDelta: -1 }, 'watchedDelta'],
        [{ watchedDelta: 15, status: 'COMPLETED' }, 'status'],
        [{ watchedDelta: 15, progress: 100 }, 'progress'],
        [{ watchedDelta: 15, ended: 'yes' }, 'ended'],
        [{ watchedDelta: 15, positionSec: '1' }, 'positionSec'],
    ])('strict body %j → 400 INVALID_PROGRESS (%s)', async (body, field) => {
        const response = await beacon(body);
        expect(response.status).toBe(400);
        expect((await response.json()).error).toEqual(expect.objectContaining({ code: 'INVALID_PROGRESS', field }));
    });

    test.each(['abc', '0', '1.5'])('section id %s → 404', async (id) => {
        expect((await beacon({ watchedDelta: 1 }, id)).status).toBe(404);
    });

    test('quiz sections, TinCan sections and media-bound courses are refused with their own codes', async () => {
        prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, sectionType: 'quiz' });
        expect((await (await beacon({ watchedDelta: 1 })).json()).error.code).toBe('SECTION_COMPLETES_BY_QUIZ');
        prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, asset: { assetType: 'scorm' } });
        expect((await (await beacon({ watchedDelta: 1 })).json()).error.code).toBe('SECTION_TRACKED_BY_XAPI');
        prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, course: { id: 46n, mediaCourseId: 5n } });
        expect((await (await beacon({ watchedDelta: 1 })).json()).error.code).toBe('USE_MEDIA_PROGRESS');
    });

    test('rate limited per learner before any work', async () => {
        takeRateLimitToken.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 9 });
        const response = await beacon({ watchedDelta: 15 });
        expect(response.status).toBe(429);
        expect(prisma.section.findUnique).not.toHaveBeenCalled();
    });
});

describe('server-credited completion', () => {
    test('an inflated claim ("watched an hour, ended") completes neither the section nor the course', async () => {
        const response = await beacon({ watchedDelta: 3600, positionSec: 600, durationSec: 600, ended: true });
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.section.completed).toBe(false);
        expect(body.section.watchedSeconds).toBeLessThanOrEqual(20);
        expect(body.course.completed).toBe(false);
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(prisma.enrollment.update.mock.calls[0][0].data.progressPercent).toBeLessThan(100);
    });

    test('paced beacons complete the section; the course is recomputed and the certificate goes through the questionnaire gate', async () => {
        jest.useFakeTimers({ now: Date.parse('2026-11-14T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        let body;
        try {
            for (let i = 0; i <= 34; i += 1) {
                body = await (await beacon({ watchedDelta: 15 })).json();
                if (body.section.completed) break;
                jest.setSystemTime(Date.now() + 15000);
            }
        } finally {
            jest.useRealTimers();
        }
        expect(body.section.completed).toBe(true);
        expect(body.section.watchedSeconds).toBeGreaterThanOrEqual(480);
        expect(body.course.completed).toBe(true);
        expect(prisma.enrollment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'completed', progressPercent: 100 }) }));
        expect(issueLegacyAutoCertificate).toHaveBeenCalledTimes(1);
        expect(body.course.certificate).toEqual(expect.objectContaining({ status: 'QUESTIONNAIRE_REQUIRED' }));
    });

    test('course progress is partial credit from server-credited time only', async () => {
        row = { ...row, progressPercent: 99, lastBeaconAt: new Date(Date.now() - 15_000) }; // a browser-reported value must not count
        const body = await (await beacon({ watchedDelta: 15 })).json();
        // 15 s credited of the 480 s (80 % of 600 s) this section needs.
        expect(body.course.progressPercent).toBe(Math.floor((15 / 480) * 100));
    });

    test('a course with a published quiz stays below 100 % until the quiz is passed', async () => {
        prisma.quiz.count.mockResolvedValue(1);
        row = { ...row, status: 'completed', watchedSeconds: 600, trackedDurationSec: 600, lastBeaconAt: new Date(Date.now() - 15000) };
        const body = await (await beacon({ watchedDelta: 15 })).json();
        expect(body.section.completed).toBe(true);
        expect(body.course.completed).toBe(false);
        expect(body.course.progressPercent).toBe(99);
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
    });

    test('two beacons racing for the same interval: the loser retries, then 409 PROGRESS_BUSY', async () => {
        prisma.$executeRaw.mockResolvedValue(0);
        const response = await beacon({ watchedDelta: 15 });
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('PROGRESS_BUSY');
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(3);
    });
});

test('QA round 4 R4-1: a package-bound section is refused (409) and nothing is credited', async () => {
    prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, lessonPackageId: 6n, asset: null });
    const response = await beacon({ watchedDelta: 15 });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('SECTION_COMPLETES_BY_PACKAGE');
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('a package section of a media-bound course still answers SECTION_COMPLETES_BY_PACKAGE', async () => {
    prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, lessonPackageId: 6n, asset: null, course: { id: 46n, mediaCourseId: 5n } });
    expect((await (await beacon({ watchedDelta: 15 })).json()).error.code).toBe('SECTION_COMPLETES_BY_PACKAGE');
});

test('a book section of a media-bound course is credited by its reading rule, not refused as USE_MEDIA_PROGRESS', async () => {
    prisma.section.findUnique.mockResolvedValueOnce({ ...SECTION, bookId: 7n, book: { pageCount: 4 }, asset: null, course: { id: 46n, mediaCourseId: 5n } });
    const response = await beacon({ watchedDelta: 15 });
    const body = await response.json();
    expect(body.error?.code).not.toBe('USE_MEDIA_PROGRESS');
    expect(prisma.bookProgress.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_bookId: { userId: 7, bookId: 7n } } }));
    expect(body.section).toMatchObject({ kind: 'book', completed: false });
});

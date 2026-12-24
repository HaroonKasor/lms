/** @jest-environment node */
// QA round 3 N1/N7: lesson-package completion is server-derived only.
jest.mock('@/lib/prisma', () => {
    const db = {
        lessonPackage: { findFirst: jest.fn(), findUnique: jest.fn(async () => ({ courseId: 46 })) },
        lessonPage: { findMany: jest.fn() },
        lessonProgress: { findUnique: jest.fn(), create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) },
        enrollment: { findFirst: jest.fn(), findMany: jest.fn() },
        section: { findMany: jest.fn(async () => [{ id: 460 }]) },
        learningProgress: { findMany: jest.fn(async () => []), upsert: jest.fn(async () => ({})) },
        $queryRaw: jest.fn(),
        $executeRaw: jest.fn(),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));
jest.mock('@/lib/learning/section-progress', () => ({
    ...jest.requireActual('@/lib/learning/section-progress'),
    recomputeLegacyCourse: jest.fn(async () => ({ progressPercent: 50, completed: false, certificate: null })),
}));

import prisma from '@/lib/prisma';
import { recomputeLegacyCourse } from '@/lib/learning/section-progress';
import { quizEnrollmentError } from '@/lib/question-bank/errors';
import { getCourseCompatMaps } from '@/lib/server/compat-db';
import { backfillPackageSection, completePackageSection, CONTENT_DWELL_SEC, creditBeacon, evaluatePackage, readState } from './service';
import { POST as progressPOST, PUT as progressPUT } from '@/app/api/lesson-packages/[id]/progress/route';
import { POST as answerPOST } from '@/app/api/lesson-packages/[id]/answer/route';

const PAGES = [
    { id: 11, orderNo: 1, type: 'content', questions: [] },
    { id: 12, orderNo: 2, type: 'quiz', questions: [{ id: 101, type: 'single', correctAnswers: ['a'], feedback: null }, { id: 102, type: 'single', correctAnswers: ['b'], feedback: null }] },
];
const at = (s) => new Date(Date.UTC(2026, 10, 14, 10, 0, s));

describe('pure rules', () => {
    test('a beacon credits at most the wall clock since the previous one, to the page the learner was on', () => {
        let { state, credit } = creditBeacon({ state: readState(null), pages: PAGES, previousPageNo: 1, watchedDelta: 3600, now: at(0) });
        expect(credit).toBe(0); // the first beacon only starts the clock
        ({ state, credit } = creditBeacon({ state, pages: PAGES, previousPageNo: 1, watchedDelta: 3600, now: at(4) }));
        expect(credit).toBe(4);
        expect(state.pages['11']).toBe(4);
    });

    test('completion needs the reading AND a first-answer score of at least 60 %', () => {
        const base = readState(null);
        expect(evaluatePackage(PAGES, base).completed).toBe(false);
        const read = { ...base, pages: { 11: CONTENT_DWELL_SEC } };
        expect(evaluatePackage(PAGES, read)).toEqual(expect.objectContaining({ contentRead: true, completed: false, score: 0 }));
        expect(evaluatePackage(PAGES, { ...read, first: { 101: true, 102: false } })).toEqual(expect.objectContaining({ score: 50, completed: false }));
        expect(evaluatePackage(PAGES, { ...read, first: { 101: true, 102: true } })).toEqual(expect.objectContaining({ score: 100, completed: true }));
        expect(evaluatePackage(PAGES, { ...base, first: { 101: true, 102: true } }).completed).toBe(false); // not read yet
    });

    test('old flat quiz_answers rows read as answers with no first-answer record', () => {
        expect(readState({ 101: ['a'] })).toEqual({ v: 2, answers: { 101: ['a'] }, first: {}, pages: {}, lastAt: null });
    });
});

describe('routes', () => {
    let row;
    const ctx = { params: Promise.resolve({ id: '5' }) };
    const json = (body) => ({ method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.lessonPackage.findFirst.mockResolvedValue({ id: 5, courseId: 46, status: 'published', pages: PAGES.map((page) => ({ ...page, questions: page.questions.map(({ correctAnswers: _hidden, ...q }) => q) })) });
        prisma.lessonPage.findMany.mockResolvedValue(PAGES);
        prisma.enrollment.findFirst.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'in_progress', progressPercent: 0, startedAt: null, learningStartAt: null, learningEndAt: null, cohorts: null });
        prisma.learningProgress.findMany.mockResolvedValue([]);
        row = { currentPage: 1, completed: 0, score: null, quizAnswers: null };
        prisma.$queryRaw.mockImplementation(async (strings) => {
            const sql = strings.join('?');
            if (sql.includes('FROM enrollments')) return [{ id: 21 }];
            if (sql.includes('FROM sections')) return [{ id: 460 }];
            return [row];
        });
        prisma.lessonProgress.findUnique.mockImplementation(async () => row);
        prisma.$executeRaw.mockImplementation(async () => {
            if (row.quizAnswers) delete row.quizAnswers.pendingProjection;
            return 1;
        });
        prisma.section.findMany.mockResolvedValue([{ id: 460 }]);
        prisma.lessonProgress.update.mockImplementation(async ({ data }) => {
            row = { ...row, ...data, ...(data.completed !== undefined ? { completed: data.completed ? 1 : 0 } : {}) };
            return row;
        });
    });

    test('N1: {completed:true} from the client is ignored; nothing completes and course progress is not forced', async () => {
        const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 2, completed: true })), ctx);
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.progress.completed).toBe(false);
        expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
        expect(recomputeLegacyCourse).not.toHaveBeenCalled();
    });

    test('N7: retries give feedback but the first answer decides the score', async () => {
        const answer = (answers) => answerPOST(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pageId: 12, answers }) }), ctx);
        let body = await (await answer({ 101: ['b'], 102: ['b'] })).json();
        expect(body.score).toBe(50);
        body = await (await answer({ 101: ['a'], 102: ['b'] })).json();
        expect(body.correct).toBe(true); // practice feedback
        expect(body.score).toBe(50); // brute force does not raise it
        expect(body.completed).toBe(false);
    });

    test('parallel same-package answers serialize before acquiring a transaction and retain the first score', async () => {
        let active = 0;
        let maxActive = 0;
        prisma.$transaction.mockImplementation(async (work) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            try {
                await new Promise((resolve) => setTimeout(resolve, 10));
                return await work(prisma);
            } finally {
                active -= 1;
            }
        });
        const answer = (answers) => answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers }), method: 'POST' }), ctx);
        try {
            const responses = await Promise.all([answer({ 101: ['b'], 102: ['b'] }), answer({ 101: ['a'], 102: ['b'] })]);
            expect(responses.map((response) => response.status)).toEqual([200, 200]);
            expect((await responses[0].json()).score).toBe(50);
            expect(await responses[1].json()).toMatchObject({ score: 50, correct: true, completed: false });
            expect(maxActive).toBe(1);
        } finally {
            prisma.$transaction.mockImplementation(async (work) => work(prisma));
        }
    });

    test('reading time plus a passing first-answer score completes the section and recomputes the course', async () => {
        row.quizAnswers = JSON.stringify({ v: 2, answers: {}, first: { 101: true, 102: true }, pages: {}, lastAt: new Date(Date.now() - 15_000).toISOString() });
        const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 2, watchedDelta: 15 })), ctx);
        const body = await response.json();
        expect(body.progress.completed).toBe(true);
        expect(prisma.learningProgress.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ sectionId: 460, status: 'completed' }) }));
        expect(recomputeLegacyCourse).toHaveBeenCalledWith(expect.objectContaining({ courseId: 46, userId: 7 }));
        expect(body.course).toEqual({ progressPercent: 50, completed: false, certificate: null });
    });


    test.each(['answer', 'progress'])('F3: already-completed package self-heals a missing section on %s', async (kind) => {
        row.completed = 1;
        row.quizAnswers = { v: 2, answers: {}, first: { 101: true, 102: true }, pages: { 11: CONTENT_DWELL_SEC } };
        const response = kind === 'answer'
            ? await answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers: { 101: ['a'], 102: ['b'] } }), method: 'POST' }), ctx)
            : await progressPUT(new Request('http://localhost/x', json({ currentPage: 2 })), ctx);
        expect(response.status).toBe(200);
        expect(prisma.learningProgress.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ sectionId: 460, status: 'completed' }) }));
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
        expect((await response.json()).course).toMatchObject({ progressPercent: 50 });
    });

    test.each(['answer', 'progress'])('F3: a repeat %s on a partially completed course skips projection and recomputation', async (kind) => {
        prisma.learningProgress.findMany.mockResolvedValue([{ sectionId: 460 }]);
        row.completed = 1;
        const response = kind === 'answer'
            ? await answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers: { 101: ['a'], 102: ['b'] } }), method: 'POST' }), ctx)
            : await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx);
        expect(response.status).toBe(200);
        expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(recomputeLegacyCourse).not.toHaveBeenCalled();
    });

    test('F3: a fully completed repeat makes no progress writes or recomputation', async () => {
        prisma.enrollment.findFirst.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'completed', progressPercent: 100 });
        prisma.learningProgress.findMany.mockResolvedValue([{ sectionId: 460 }]);
        row.completed = 1;
        const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx);
        expect(response.status).toBe(200);
        expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
        expect(recomputeLegacyCourse).not.toHaveBeenCalled();
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect((await response.json()).course).toBeNull();
    });

    test('backfill skips a learner denied by the completion lock and keeps the cursor', async () => {
        row.completed = 1;
        prisma.enrollment.findMany.mockResolvedValueOnce([
            { id: 21, userId: 7, courseId: 46 },
            { id: 22, userId: 8, courseId: 46 },
        ]);
        recomputeLegacyCourse.mockRejectedValueOnce(quizEnrollmentError('NOT_ACTIVE'));

        await expect(backfillPackageSection({ sectionId: 460, courseId: 46, packageId: 5 }))
            .resolves.toEqual({ projected: 0, hasMore: true, nextAfterId: '21' });
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    });

    test('F3: a projection whose course recomputation failed can be repaired on retry', async () => {
        const args = { userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } };
        recomputeLegacyCourse.mockRejectedValueOnce(new Error('temporary recompute failure'));
        await expect(completePackageSection(args)).rejects.toThrow('temporary recompute failure');
        prisma.learningProgress.findMany.mockResolvedValue([{ sectionId: 460 }]);
        await expect(completePackageSection(args)).resolves.toMatchObject({ course: { progressPercent: 50 } });
        expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(2);
    });

    test.each([
        ['answer', { code: 'PROGRESS_BUSY' }],
        ['progress', { code: 'PROGRESS_BUSY' }],
        ['answer', { code: 'P2024' }],
        ['progress', { code: 'P2028', message: 'Transaction expired' }],
    ])('a committed %s returns course: null on projection failure %j and the next request repairs it', async (kind, error) => {
        row.completed = 1;
        const send = () => kind === 'answer'
            ? answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers: { 101: ['a'], 102: ['b'] } }), method: 'POST' }), ctx)
            : progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx);
        recomputeLegacyCourse.mockRejectedValueOnce(error);
        const committed = await send();
        expect(committed.status).toBe(200);
        expect(await committed.json()).toMatchObject({ course: null });
        expect(prisma.lessonProgress.update).toHaveBeenCalled();
        expect(row.quizAnswers.pendingProjection).toMatchObject({ enrollmentId: '21' });
        prisma.learningProgress.findMany.mockResolvedValue([{ sectionId: 460 }]);
        expect((await send()).status).toBe(200);
        expect(row.quizAnswers.pendingProjection).toBeUndefined();
        expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(2);
        expect((await send()).status).toBe(200);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(2);
    });

    test('an insert race on a new package progress row retries under ReadCommitted', async () => {
        prisma.$queryRaw.mockResolvedValueOnce([]);
        prisma.lessonProgress.create.mockRejectedValueOnce({ code: 'P2002' });
        const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 2 })), ctx);
        expect(response.status).toBe(200);
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
        expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    });

    test('F3: binding a second section only projects the missing section', async () => {
        prisma.section.findMany.mockResolvedValue([{ id: 460 }, { id: 461 }]);
        prisma.learningProgress.findMany.mockResolvedValue([{ sectionId: 460 }]);
        await completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } });
        expect(prisma.learningProgress.upsert.mock.calls.map(([arg]) => arg.create.sectionId)).toEqual([461]);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    });

    test('rechecks course approval on the enrollment transaction after acquiring the lock', async () => {
        const reads = [];
        const tx = {
            $queryRaw: jest.fn(async (sql) => {
                expect(sql.join('?')).toContain('FROM enrollments WHERE id = ? FOR UPDATE');
                reads.push('lock');
                return [{ id: 21 }];
            }),
            lessonPackage: { findUnique: jest.fn(async () => ({ courseId: 46 })) },
            enrollment: { findFirst: jest.fn(async ({ select }) => {
                reads.push('approval');
                return {
                    id: 21, courseId: 46, status: 'enrolled', startedAt: null,
                    ...(select.courses ? { courses: { compatAutoApprove: false } } : {}),
                };
            }) },
            section: { findMany: jest.fn(async () => [{ id: 460 }]) },
            learningProgress: { findMany: jest.fn(async () => []), upsert: jest.fn() },
        };
        prisma.$transaction.mockImplementationOnce(async (work) => work(tx));

        await expect(completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } })).resolves.toBeNull();
        expect(reads).toEqual(['lock', 'approval']);
        expect(prisma.enrollment.findFirst).toHaveBeenCalledTimes(1);
        expect(getCourseCompatMaps).not.toHaveBeenCalled();
        expect(tx.learningProgress.upsert).not.toHaveBeenCalled();
        expect(recomputeLegacyCourse).not.toHaveBeenCalled();
    });

    test('a rebind after the projection lookup cannot write progress for stale content', async () => {
        const query = prisma.$queryRaw.getMockImplementation();
        prisma.$queryRaw.mockImplementation(async (sql, ...values) => {
            if (sql.join('?').includes('FROM sections')) return [];
            return query(sql, ...values);
        });

        await expect(completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } }))
            .rejects.toMatchObject({ code: 'PROGRESS_BUSY' });
        const sectionLock = prisma.$queryRaw.mock.calls.find(([sql]) => sql.join('?').includes('FROM sections'));
        expect(sectionLock[0].join('?')).toMatch(/lesson_package_id <=> \?.*FOR UPDATE/);
        expect(sectionLock.slice(-2)).toEqual([5, null]);
        expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
        expect(recomputeLegacyCourse).not.toHaveBeenCalled();
    });

    test('completion projects each active section bound to the same package, then recomputes once', async () => {
        prisma.section.findMany.mockResolvedValue([{ id: 460 }, { id: 461 }]);
        await completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } });
        expect(prisma.section.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { courseId: 46, lessonPackageId: 5, isActive: true, sectionType: { not: 'quiz' } },
        }));
        expect(prisma.learningProgress.upsert.mock.calls.map(([arg]) => arg.create.sectionId)).toEqual([460, 461]);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    });

    test('a transient projection deadlock retries before recomputing the course', async () => {
        prisma.$transaction.mockRejectedValueOnce({ code: 'P2034' });
        await completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 46 } });
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
        expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    });

    test('an enrollment for another course cannot receive the package completion', async () => {
        await expect(completePackageSection({ userId: 7, packageId: 5, enrollment: { id: 21, courseId: 99 } })).resolves.toBeNull();
        expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
    });

    test.each([
        { code: 'P2034' },
        { code: 'P2002', meta: { modelName: 'LessonProgress', target: 'PRIMARY' } },
        { code: 'P2010', meta: { code: '1213' } },
        { code: 'P2002', meta: { modelName: 'LearningProgress', target: 'uq_learning_progress_enrollment_section' } },
    ])('progress contention %j returns the section beacon error on both routes', async (error) => {
        prisma.$transaction.mockImplementation(async () => { throw error; });
        try {
            const responses = [
                await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx),
                await answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers: { 101: ['a'], 102: ['b'] } }), method: 'POST' }), ctx),
            ];
            for (const response of responses) {
                expect(response.status).toBe(409);
                expect(await response.json()).toEqual({ error: { code: 'PROGRESS_BUSY', message: 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่' } });
            }
        } finally {
            prisma.$transaction.mockImplementation(async (work) => work(prisma));
        }
    });

    test('a unique error unrelated to progress remains an internal error', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        prisma.$transaction.mockRejectedValueOnce({ code: 'P2002', meta: { modelName: 'User', target: 'uq_users_username' } });
        try {
            const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx);
            expect(response.status).toBe(500);
            expect((await response.json()).error.code).toBe('INTERNAL_ERROR');
            expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    test('N5: a pending enrolment or one outside its window is refused like the player', async () => {
        prisma.enrollment.findFirst.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'in_progress', learningStartAt: null, learningEndAt: new Date(Date.now() - 86_400_000), cohorts: null });
        const expired = await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx);
        expect(expired.status).toBe(403);
        expect((await expired.json()).error.code).toBe('LEARN_WINDOW_EXPIRED');
        prisma.enrollment.findFirst.mockResolvedValue(null); // pending/rejected rows are not candidate statuses
        expect((await progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx)).status).toBe(403);
    });

    test.each([[{ currentPage: 1, completed: 'yes' }], [{ currentPage: 1, watchedDelta: '5' }], [{ currentPage: 1, extra: 1 }], [{ currentPage: 9 }]])('strict body %j → 400', async (body) => {
        expect((await progressPUT(new Request('http://localhost/x', json(body)), ctx)).status).toBe(400);
    });

    test.each([
        [{ code: 'P2024' }, 503, 'SERVICE_UNAVAILABLE'],
        [{ code: 'P2028', message: 'Transaction expired' }, 503, 'SERVICE_UNAVAILABLE'],
        [{ code: 'P2028', message: 'Unknown transaction' }, 500, 'INTERNAL_ERROR'],
    ])('both package writes classify database failure %j before any commit', async (error, status, code) => {
        const log = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            for (const send of [
                () => progressPUT(new Request('http://localhost/x', json({ currentPage: 1 })), ctx),
                () => progressPOST(new Request('http://localhost/x', { ...json({ currentPage: 1 }), method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost' } }), ctx),
                () => answerPOST(new Request('http://localhost/x', { ...json({ pageId: 12, answers: { 101: ['a'], 102: ['b'] } }), method: 'POST' }), ctx),
            ]) {
                prisma.$transaction.mockRejectedValueOnce(error);
                const response = await send();
                expect(response.status).toBe(status);
                expect((await response.json()).error.code).toBe(code);
                if (status === 503) expect(response.headers.get('Retry-After')).toBe('1');
            }
        } finally {
            log.mockRestore();
        }
    });
});

describe('QA round 3 N10: bad ids and image names are 404, never 500', () => {
    test.each([[Number.NaN, '11111111-1111-1111-1111-111111111111.png'], [5, '../../.env'], [5, 'x.svg'], [-1, '11111111-1111-1111-1111-111111111111.png']])('package %s image %s → 404', async (id, image) => {
        const { readablePackageImage, learnerPackage } = jest.requireActual('./service');
        await expect(readablePackageImage(id, image, { uid: 7, role: 'learner', isAdmin: false })).rejects.toMatchObject({ status: 404 });
        if (!Number.isSafeInteger(id) || id <= 0) await expect(learnerPackage(id, { uid: 7 })).rejects.toMatchObject({ status: 404 });
    });
});


test('N1: when the eligible candidate query is empty, backfill performs no learner transactions', async () => {
    jest.clearAllMocks();
    prisma.enrollment.findMany.mockResolvedValue([]);
    await expect(backfillPackageSection({ sectionId: 460, courseId: 46, packageId: 5, afterId: 21 })).resolves.toEqual({
        projected: 0, hasMore: false,
    });
    expect(prisma.enrollment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.enrollment.findMany.mock.calls[0][0]).toMatchObject({
        where: { courseId: 46, id: { gt: 21 } },
        orderBy: { id: 'asc' },
        take: 2,
        select: { id: true, userId: true, courseId: true },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    expect(recomputeLegacyCourse).not.toHaveBeenCalled();
});

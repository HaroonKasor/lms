/** @jest-environment node */
// QA round 3 N1/N7: lesson-package completion is server-derived only.
jest.mock('@/lib/prisma', () => {
    const db = {
        lessonPackage: { findFirst: jest.fn(), findUnique: jest.fn(async () => ({ courseId: 46 })) },
        lessonPage: { findMany: jest.fn() },
        lessonProgress: { upsert: jest.fn(async () => ({})), update: jest.fn(async () => ({})) },
        enrollment: { findFirst: jest.fn() },
        section: { findFirst: jest.fn(async () => ({ id: 460 })) },
        learningProgress: { upsert: jest.fn(async () => ({})) },
        $queryRaw: jest.fn(),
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
import { CONTENT_DWELL_SEC, creditBeacon, evaluatePackage, readState } from './service';
import { PUT as progressPUT } from '@/app/api/lesson-packages/[id]/progress/route';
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
        row = { currentPage: 1, completed: 0, score: null, quizAnswers: null };
        prisma.$queryRaw.mockImplementation(async () => [row]);
        prisma.lessonProgress.update.mockImplementation(async ({ data }) => {
            row = { ...row, ...data, completed: data.completed ? 1 : 0 };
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

    test('reading time plus a passing first-answer score completes the section and recomputes the course', async () => {
        row.quizAnswers = JSON.stringify({ v: 2, answers: {}, first: { 101: true, 102: true }, pages: {}, lastAt: new Date(Date.now() - 15_000).toISOString() });
        const response = await progressPUT(new Request('http://localhost/x', json({ currentPage: 2, watchedDelta: 15 })), ctx);
        const body = await response.json();
        expect(body.progress.completed).toBe(true);
        expect(prisma.learningProgress.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ sectionId: 460, status: 'completed' }) }));
        expect(recomputeLegacyCourse).toHaveBeenCalledWith(expect.objectContaining({ courseId: 46, userId: 7 }));
        expect(body.course).toEqual({ progressPercent: 50, completed: false, certificate: null });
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
});

describe('QA round 3 N10: bad ids and image names are 404, never 500', () => {
    test.each([[Number.NaN, '11111111-1111-1111-1111-111111111111.png'], [5, '../../.env'], [5, 'x.svg'], [-1, '11111111-1111-1111-1111-111111111111.png']])('package %s image %s → 404', async (id, image) => {
        const { readablePackageImage, learnerPackage } = jest.requireActual('./service');
        await expect(readablePackageImage(id, image, { uid: 7, role: 'learner', isAdmin: false })).rejects.toMatchObject({ status: 404 });
        if (!Number.isSafeInteger(id) || id <= 0) await expect(learnerPackage(id, { uid: 7 })).rejects.toMatchObject({ status: 404 });
    });
});

/** @jest-environment node */
// Phase 6 gaps 3/4/5/7: draft vs published content, unpublish, in-use guards,
// stable question ids, learner per-page state and the sendBeacon progress path.
jest.mock('@/lib/prisma', () => {
    const db = {
        lessonPackage: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(async () => ({})) },
        lessonPage: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), delete: jest.fn(), count: jest.fn(async () => 0), create: jest.fn() },
        lessonQuizQuestion: { findMany: jest.fn(async () => []), deleteMany: jest.fn(), update: jest.fn(), create: jest.fn(), createMany: jest.fn() },
        lessonProgress: { findUnique: jest.fn(async () => null), upsert: jest.fn(async () => ({})), update: jest.fn() },
        section: { findMany: jest.fn(async () => []), findFirst: jest.fn(async () => null) },
        $queryRaw: jest.fn(async () => [{ currentPage: 1, completed: 0, score: null, quizAnswers: null }]),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));
jest.mock('@/lib/server/qr-enroll', () => ({ isSameOriginRequest: jest.fn(() => true) }));
jest.mock('@/lib/learning/section-progress', () => ({
    ...jest.requireActual('@/lib/learning/section-progress'),
    findSectionEnrollment: jest.fn(async () => ({ allowed: true, enrollment: { id: 21n } })),
    recomputeLegacyCourse: jest.fn(async () => ({ progressPercent: 10, completed: false, certificate: null })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { isSameOriginRequest } from '@/lib/server/qr-enroll';
import { beginDraftEdit, learnerProgressView, publishedContent, snapshotOf, validateQuestions } from './service';
import { GET as listPackages } from '@/app/api/admin/lesson-packages/route';
import { DELETE as deletePackage, GET as getPackage } from '@/app/api/admin/lesson-packages/[id]/route';
import { POST as createPage } from '@/app/api/admin/lesson-packages/[id]/pages/route';
import { PATCH as patchPage } from '@/app/api/admin/lesson-packages/[id]/pages/[pageId]/route';
import { POST as publish } from '@/app/api/admin/lesson-packages/[id]/publish/route';
import { POST as unpublish } from '@/app/api/admin/lesson-packages/[id]/unpublish/route';
import { GET as learnerGet } from '@/app/api/lesson-packages/[id]/route';
import { POST as beaconPost, PUT as progressPut } from '@/app/api/lesson-packages/[id]/progress/route';

const admin = { uid: 1, isAdmin: true, role: 'admin', organizationId: 1 };
const learner = { uid: 7, isAdmin: false, role: 'learner', organizationId: 1 };
const DRAFT = [
    { id: 11n, orderNo: 1, type: 'content', markdown: 'draft text', imageRefs: [], questions: [] },
    { id: 12n, orderNo: 2, type: 'quiz', markdown: null, imageRefs: [], questions: [{ id: 101n, orderNo: 1, type: 'single', question: 'Q?', options: ['a', 'b'], correctAnswers: ['a'], feedback: 'fb' }] },
];
const PUBLISHED = snapshotOf('Published title', [
    { id: 11, orderNo: 1, type: 'content', markdown: 'published text', imageRefs: [], questions: [] },
    { id: 12, orderNo: 2, type: 'quiz', markdown: null, imageRefs: [], questions: [{ id: 101, orderNo: 1, type: 'single', question: 'Q?', options: ['a', 'b'], correctAnswers: ['a'], feedback: null }] },
]);
const params = (extra = {}) => ({ params: Promise.resolve({ id: '5', ...extra }) });
const json = (url, method, body, headers = { 'content-type': 'application/json' }) => new Request(`http://localhost${url}`, { method, headers, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
const pkgRow = (patch = {}) => ({ id: 5n, courseId: 46n, createdById: 1n, status: 'published', version: 2, title: 'Draft title', publishedSnapshot: PUBLISHED, ...patch });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: admin, response: null });
    prisma.lessonPackage.findFirst.mockResolvedValue(pkgRow());
    prisma.lessonPage.findMany.mockResolvedValue(DRAFT);
    prisma.section.findMany.mockResolvedValue([]);
    isSameOriginRequest.mockReturnValue(true);
});

describe('snapshots', () => {
    test('snapshotOf keeps ids (as numbers), order, Markdown and the answer key', () => {
        const snap = snapshotOf('T', DRAFT);
        expect(snap).toMatchObject({ v: 1, title: 'T' });
        expect(snap.pages[1]).toEqual({ id: 12, orderNo: 2, type: 'quiz', markdown: '', imageRefs: [], questions: [{ id: 101, orderNo: 1, type: 'single', question: 'Q?', options: ['a', 'b'], correctAnswers: ['a'], feedback: 'fb' }] });
    });

    test('learners get the snapshot; a legacy published package without one is read live', async () => {
        expect((await publishedContent(pkgRow())).pages[0].markdown).toBe('published text');
        expect(prisma.lessonPage.findMany).not.toHaveBeenCalled();
        const legacy = await publishedContent(pkgRow({ publishedSnapshot: null }));
        expect(legacy.pages[0].markdown).toBe('draft text');
    });

    test('beginDraftEdit freezes a legacy published package before the first edit and flags it', async () => {
        prisma.lessonPackage.findUnique.mockResolvedValueOnce({ title: 'Draft title', publishedSnapshot: null });
        await beginDraftEdit(prisma, { id: 5n, status: 'published' });
        const data = prisma.lessonPackage.update.mock.calls[0][0].data;
        expect(data.draftDirty).toBe(true);
        expect(data.publishedSnapshot.pages[0].markdown).toBe('draft text');
    });

    test('beginDraftEdit keeps an existing snapshot; a draft only bumps updatedAt', async () => {
        prisma.lessonPackage.findUnique.mockResolvedValueOnce({ title: 'x', publishedSnapshot: PUBLISHED });
        await beginDraftEdit(prisma, { id: 5n, status: 'published' });
        expect(prisma.lessonPackage.update.mock.calls[0][0].data).not.toHaveProperty('publishedSnapshot');
        await beginDraftEdit(prisma, { id: 5n, status: 'draft' });
        expect(Object.keys(prisma.lessonPackage.update.mock.calls[1][0].data)).toEqual(['updatedAt']);
    });

    test('validateQuestions keeps a positive integer id and rejects anything else', () => {
        const base = { type: 'single', question: 'Q', options: ['a', 'b'], correctAnswers: ['a'] };
        expect(validateQuestions([{ ...base, id: 101 }])[0].id).toBe(101);
        expect(validateQuestions([base])[0].id).toBeUndefined();
        expect(() => validateQuestions([{ ...base, id: '101' }])).toThrow();
        expect(() => validateQuestions([{ ...base, id: -1 }])).toThrow();
    });
});

describe('learner reads the published version only', () => {
    beforeEach(() => requireSession.mockResolvedValue({ session: learner, response: null }));

    test('GET shows the snapshot (title, Markdown) and never the answer key', async () => {
        const response = await learnerGet(json('/api/lesson-packages/5', 'GET'), params());
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.package.title).toBe('Published title');
        expect(body.package.pages[0].markdown).toBe('published text');
        expect(JSON.stringify(body)).not.toContain('correctAnswers');
        expect(body.progress).toBeNull();
    });

    test('GET returns per-page reading state (gap 7)', async () => {
        prisma.lessonProgress.findUnique.mockResolvedValueOnce({ currentPage: 2, completed: false, score: null, updatedAt: new Date('2026-11-14T00:00:00Z'), quizAnswers: { v: 2, answers: {}, first: { 101: true }, pages: { 11: 12.5 }, lastAt: null } });
        const body = await (await learnerGet(json('/api/lesson-packages/5', 'GET'), params())).json();
        expect(body.progress).toMatchObject({ currentPage: 2, completed: false, score: 100, contentRead: true, questionsAnswered: 1, questionCount: 1 });
        expect(body.progress.pages).toEqual([
            { pageId: 11, type: 'content', read: true, readSeconds: 10 },
            { pageId: 12, type: 'quiz', answered: true },
        ]);
    });

    test('learnerProgressView: a page is read only after 10 s', () => {
        const view = learnerProgressView(PUBLISHED.pages, { currentPage: 9, quizAnswers: { v: 2, pages: { 11: 4 }, first: {}, answers: {} } });
        expect(view.currentPage).toBe(2); // clamped to the page count
        expect(view.pages[0]).toEqual({ pageId: 11, type: 'content', read: false, readSeconds: 4 });
        expect(view.pages[1]).toEqual({ pageId: 12, type: 'quiz', answered: false });
    });
});

describe('sendBeacon progress (gap 7)', () => {
    beforeEach(() => {
        requireSession.mockResolvedValue({ session: learner, response: null });
        prisma.lessonProgress.update.mockResolvedValue({ currentPage: 1, completed: false, quizAnswers: { v: 2, pages: {}, first: {}, answers: {} }, updatedAt: new Date() });
    });

    test('POST with a text/plain JSON body is accepted with the same rules as PUT', async () => {
        const response = await beaconPost(json('/api/lesson-packages/5/progress', 'POST', { currentPage: 1, watchedDelta: 5 }, { 'content-type': 'text/plain;charset=UTF-8' }), params());
        expect(response.status).toBe(200);
        expect(prisma.lessonProgress.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ currentPage: 1 }) }));
        expect((await response.json()).progress.pages).toHaveLength(2);
    });

    test('a cross-site beacon is refused 403 CROSS_SITE_REQUEST', async () => {
        isSameOriginRequest.mockReturnValueOnce(false);
        const response = await beaconPost(json('/api/lesson-packages/5/progress', 'POST', { currentPage: 1 }, { 'content-type': 'text/plain' }), params());
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe('CROSS_SITE_REQUEST');
        expect(prisma.lessonProgress.update).not.toHaveBeenCalled();
    });

    test('a form-encoded beacon is 415; PUT still requires application/json', async () => {
        expect((await beaconPost(json('/api/lesson-packages/5/progress', 'POST', 'currentPage=1', { 'content-type': 'application/x-www-form-urlencoded' }), params())).status).toBe(415);
        expect((await progressPut(json('/api/lesson-packages/5/progress', 'PUT', { currentPage: 1 }, { 'content-type': 'text/plain' }), params())).status).toBe(415);
    });

    test('the beacon keeps the strict body: unknown keys and out-of-range pages are 400', async () => {
        expect((await beaconPost(json('/api/lesson-packages/5/progress', 'POST', { currentPage: 1, credit: 999 }, { 'content-type': 'text/plain' }), params())).status).toBe(400);
        expect((await beaconPost(json('/api/lesson-packages/5/progress', 'POST', { currentPage: 3 }, { 'content-type': 'text/plain' }), params())).status).toBe(400);
    });
});

describe('admin: publish, unpublish, delete, usage (gaps 3/4/5)', () => {
    test('list shows updatedAt, publishedAt, editedAfterPublish and usageCount', async () => {
        const updatedAt = new Date('2026-11-14T10:00:00Z');
        prisma.lessonPackage.findMany.mockResolvedValueOnce([
            { id: 5n, courseId: 46n, title: 'A', status: 'published', version: 3, updatedAt, publishedAt: updatedAt, draftDirty: true, _count: { pages: 2, sections: 1 } },
            { id: 6n, courseId: 46n, title: 'B', status: 'draft', version: 1, updatedAt, publishedAt: null, draftDirty: true, _count: { pages: 0, sections: 0 } },
        ]);
        const body = await (await listPackages(json('/api/admin/lesson-packages', 'GET'))).json();
        expect(body.packages[0]).toMatchObject({ id: 5, editedAfterPublish: true, usageCount: 1, pageCount: 2, updatedAt: updatedAt.toISOString() });
        expect(body.packages[1].editedAfterPublish).toBe(false); // a draft has nothing published to differ from
    });

    test('GET shows where the package is used and never the snapshot', async () => {
        prisma.lessonPackage.findUnique.mockResolvedValueOnce({ ...pkgRow(), publishedSnapshot: undefined, draftDirty: true, pages: [] });
        prisma.section.findMany.mockResolvedValueOnce([{ id: 460n, title: 'บทที่ 1', isActive: true, courseId: 46n, course: { title: 'คอร์ส' } }]);
        const body = await (await getPackage(json('/api/admin/lesson-packages/5', 'GET'), params())).json();
        expect(body.package.usage).toEqual([{ courseId: 46, courseTitle: 'คอร์ส', sectionId: 460, sectionTitle: 'บทที่ 1', active: true }]);
        expect(body.package.editedAfterPublish).toBe(true);
        expect(prisma.lessonPackage.findUnique.mock.calls[0][0].select).not.toHaveProperty('publishedSnapshot');
    });


    test('published admin view uses the snapshot title, pages and keys, even with draft changes', async () => {
        prisma.lessonPackage.findUnique.mockImplementationOnce(async ({ select }) => ({
            ...pkgRow({ draftDirty: true }), pages: DRAFT,
            publishedSnapshot: select?.publishedSnapshot ? PUBLISHED : undefined,
        }));
        const response = await getPackage(json('/api/admin/lesson-packages/5?version=published', 'GET'), params());
        expect(response.status).toBe(200);
        const { package: result } = await response.json();
        expect(result).toMatchObject({ title: 'Published title', requestedVersion: 'published', editedAfterPublish: true });
        expect(result.pages).toEqual(PUBLISHED.pages);
        expect(result).not.toHaveProperty('publishedSnapshot');
    });

    test('published admin view reads the legacy live pages when no snapshot exists', async () => {
        prisma.lessonPackage.findUnique.mockResolvedValueOnce(pkgRow({ publishedSnapshot: null }));
        const response = await getPackage(json('/api/admin/lesson-packages/5?version=published', 'GET'), params());
        expect(response.status).toBe(200);
        expect((await response.json()).package.pages[0].markdown).toBe('draft text');
    });

    test('published admin view is available to an owner, but forbidden to another instructor', async () => {
        requireSession.mockResolvedValueOnce({ session: { ...admin, isAdmin: false, role: 'instructor' } });
        prisma.lessonPackage.findUnique.mockResolvedValueOnce(pkgRow());
        expect((await getPackage(json('/x?version=published', 'GET'), params())).status).toBe(200);
        requireSession.mockResolvedValueOnce({ session: { ...admin, uid: 9, isAdmin: false, role: 'instructor' } });
        const forbidden = await getPackage(json('/x?version=published', 'GET'), params());
        expect(forbidden.status).toBe(403);
        expect((await forbidden.json()).error.code).toBe('LESSON_PACKAGE_FORBIDDEN');
    });

    test('published admin view of a draft is 404', async () => {
        prisma.lessonPackage.findFirst.mockResolvedValueOnce(pkgRow({ status: 'draft' }));
        const response = await getPackage(json('/x?version=published', 'GET'), params());
        expect(response.status).toBe(404);
        expect((await response.json()).error.code).toBe('LESSON_PACKAGE_NOT_PUBLISHED');
    });

    test('new quiz page returns question ids in request order', async () => {
        prisma.lessonPage.create.mockResolvedValueOnce({ id: 33n, orderNo: 3, type: 'quiz' });
        prisma.lessonQuizQuestion.create.mockResolvedValueOnce({ id: 72n }).mockResolvedValueOnce({ id: 89n });
        const question = { type: 'single', question: 'Q', options: ['a', 'b'], correctAnswers: ['a'] };
        const response = await createPage(json('/x/pages', 'POST', { type: 'quiz', questions: [question, question] }), params());
        expect(response.status).toBe(201);
        expect((await response.json()).page).toEqual({ id: 33, type: 'quiz', orderNo: 3, questionIds: [72, 89] });
    });

    test('publish copies the draft into a new snapshot and clears the edited flag', async () => {
        prisma.lessonPackage.findUnique.mockResolvedValueOnce({ title: 'Draft title' });
        prisma.lessonPackage.update.mockResolvedValueOnce({ id: 5n, status: 'published', version: 3, publishedAt: new Date() });
        const response = await publish(json('/api/admin/lesson-packages/5/publish', 'POST'), params());
        expect(response.status).toBe(200);
        const data = prisma.lessonPackage.update.mock.calls[0][0].data;
        expect(data).toMatchObject({ status: 'published', version: { increment: 1 }, draftDirty: false });
        expect(data.publishedSnapshot.title).toBe('Draft title');
        expect(data.publishedSnapshot.pages[0].markdown).toBe('draft text');
    });

    test('unpublish: a draft is 409; a package used by an active section is 409 PACKAGE_IN_USE', async () => {
        prisma.lessonPackage.findFirst.mockResolvedValueOnce(pkgRow({ status: 'draft' }));
        expect((await unpublish(json('/x', 'POST'), params())).status).toBe(409);
        prisma.section.findMany.mockResolvedValueOnce([{ id: 460n, title: 's', isActive: true, courseId: 46n, course: { title: 'c' } }]);
        const response = await unpublish(json('/x', 'POST'), params());
        expect(response.status).toBe(409);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'PACKAGE_IN_USE', usage: [{ sectionId: 460, active: true }] } });
        expect(prisma.lessonPackage.update).not.toHaveBeenCalled();
    });

    test('unpublish of an unused package returns it to draft and drops the learner copy', async () => {
        prisma.section.findMany.mockResolvedValueOnce([{ id: 460n, title: 's', isActive: false, courseId: 46n, course: { title: 'c' } }]);
        prisma.lessonPackage.update.mockResolvedValueOnce({ id: 5n, status: 'draft', version: 2 });
        expect((await unpublish(json('/x', 'POST'), params())).status).toBe(200);
        expect(prisma.lessonPackage.update.mock.calls[0][0].data).toEqual({ status: 'draft', publishedSnapshot: 'DbNull', publishedAt: null, draftDirty: false });
    });

    test('delete: in use → 409 PACKAGE_IN_USE; published → 409 PACKAGE_PUBLISHED; unbound draft → 204', async () => {
        prisma.section.findMany.mockResolvedValueOnce([{ id: 460n, title: 's', isActive: false, courseId: 46n, course: { title: 'c' } }]);
        const used = await deletePackage(json('/x', 'DELETE'), params());
        expect(used.status).toBe(409);
        expect((await used.json()).error.code).toBe('PACKAGE_IN_USE');
        const published = await deletePackage(json('/x', 'DELETE'), params());
        expect((await published.json()).error.code).toBe('PACKAGE_PUBLISHED');
        prisma.lessonPackage.findFirst.mockResolvedValueOnce(pkgRow({ status: 'draft' }));
        expect((await deletePackage(json('/x', 'DELETE'), params())).status).toBe(204);
        expect(prisma.lessonPackage.update).toHaveBeenCalledTimes(1);
    });
});

describe('page PATCH keeps question ids stable (gap 5)', () => {
    const page = (questions) => ({ type: 'quiz', questions });
    const q = (extra = {}) => ({ type: 'single', question: 'Q?', options: ['a', 'b'], correctAnswers: ['a'], ...extra });
    beforeEach(() => {
        prisma.lessonPage.findFirst.mockResolvedValue({ id: 12n, packageId: 5n });
        prisma.lessonQuizQuestion.findMany.mockResolvedValue([{ id: 101n }, { id: 102n }]);
        prisma.lessonPage.update.mockResolvedValue({ id: 12n, orderNo: 2, type: 'quiz' });
        prisma.lessonPackage.findUnique.mockResolvedValue({ title: 't', publishedSnapshot: PUBLISHED });
    });

    test('an edited question keeps its id, a new one is created, a missing one is removed', async () => {
        const response = await patchPage(json('/x', 'PATCH', page([q({ question: 'new text' }), q({ id: 101, question: 'edited' })])), params({ pageId: '12' }));
        expect(response.status).toBe(200);
        expect(prisma.lessonQuizQuestion.deleteMany).toHaveBeenCalledWith({ where: { pageId: 12n, id: { notIn: [101] } } });
        expect(prisma.lessonQuizQuestion.update).toHaveBeenCalledWith({ where: { id: 101 }, data: expect.objectContaining({ orderNo: 2, question: 'edited' }) });
        expect(prisma.lessonQuizQuestion.create).toHaveBeenCalledWith({ data: expect.objectContaining({ pageId: 12n, orderNo: 1, question: 'new text' }) });
        // The published package is flagged as edited (learners keep the old version).
        expect(prisma.lessonPackage.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ draftDirty: true }) }));
    });

    test('an id that is not a question of this page, or a repeated id, is 400 and nothing changes', async () => {
        expect((await patchPage(json('/x', 'PATCH', page([q({ id: 999 })])), params({ pageId: '12' }))).status).toBe(400);
        expect((await patchPage(json('/x', 'PATCH', page([q({ id: 101 }), q({ id: 101 })])), params({ pageId: '12' }))).status).toBe(400);
        expect(prisma.lessonQuizQuestion.deleteMany).not.toHaveBeenCalled();
        expect(prisma.lessonPackage.update).not.toHaveBeenCalled();
    });
});

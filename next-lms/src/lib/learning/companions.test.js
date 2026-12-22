/** @jest-environment node */
// Phase 6 gap 1: GET /api/courses/:id/companions (learner API for the player's
// lesson panel), with the player's enrolment rule and the learner's progress.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findFirst: jest.fn() },
        section: { findMany: jest.fn() },
        bookCourse: { findMany: jest.fn(async () => []) },
        lessonProgress: { findMany: jest.fn(async () => []) },
        bookProgress: { findMany: jest.fn(async () => []) },
        learningProgress: { findMany: jest.fn(async () => []) },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/learning/section-progress', () => ({ findSectionEnrollment: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { findSectionEnrollment } from '@/lib/learning/section-progress';
import { GET } from '@/app/api/courses/[id]/companions/route';

const learner = { uid: 7, role: 'learner', isAdmin: false };
const get = (id = '46') => GET(new Request(`http://localhost/api/courses/${id}/companions`), { params: Promise.resolve({ id }) });
const book = (patch = {}) => ({ id: 9n, title: 'คู่มือ', status: 'published', visibility: 'course_only', deletedAt: null, pageCount: 12, ...patch });
const pkg = (patch = {}) => ({ id: 5n, courseId: 46n, title: 'live title', status: 'published', deletedAt: null, publishedSnapshot: { title: 'Published', pages: [{}, {}, {}] }, _count: { pages: 9 }, ...patch });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: learner, response: null });
    prisma.course.findFirst.mockImplementation(async ({ where }) => (where.OR ? null : { id: 46n }));
    findSectionEnrollment.mockResolvedValue({ allowed: true, enrollment: { id: 21n } });
    prisma.section.findMany.mockResolvedValue([
        { id: 459n, orderNo: 1, sectionType: 'lesson', lessonPackage: null, book: null },
        { id: 460n, orderNo: 2, lessonPackage: pkg(), book: null },
        { id: 461n, orderNo: 3, lessonPackage: null, book: book() },
        { id: 462n, orderNo: 4, lessonPackage: pkg({ id: 6n, status: 'draft' }), book: book({ id: 10n, visibility: 'hidden' }) },
    ]);
});

test('a learner gets the published packages and readable books with their own progress', async () => {
    prisma.bookCourse.findMany.mockResolvedValueOnce([{ book: book({ id: 11n, title: 'เสริม', pageCount: 4 }) }, { book: book() }]);
    prisma.lessonProgress.findMany.mockResolvedValueOnce([{ packageId: 5n, currentPage: 2, completed: false, score: { toString: () => '50' } }]);
    prisma.bookProgress.findMany.mockResolvedValueOnce([{ bookId: 9n, lastPage: 12 }, { bookId: 11n, lastPage: 4 }]);
    prisma.learningProgress.findMany.mockResolvedValueOnce([{ sectionId: 461n, status: 'in_progress' }]);
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
        courseId: 46,
        preview: false,
        packages: [{ id: 5, title: 'Published', pageCount: 3, sectionId: 460, order: 2, progress: { currentPage: 2, completed: false, score: 50 } }],
        books: [
            // A section book completes by its section rule (time + last page), not by the last page alone.
            { id: 9, title: 'คู่มือ', pageCount: 12, sectionId: 461, order: 3, progress: { lastPage: 12, completed: false } },
            { id: 11, title: 'เสริม', pageCount: 4, sectionId: null, order: null, progress: { lastPage: 4, completed: true } },
        ],
        clipsOrder: 1,
    });
    expect(prisma.learningProgress.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { enrollmentId: 21n, sectionId: { in: [461] } } }));
});

test('a package the learner has not opened yet starts at page 1', async () => {
    const body = await (await get()).json();
    expect(body.packages[0].progress).toEqual({ currentPage: 1, completed: false, score: null });
    expect(body.books[0].progress).toEqual({ lastPage: null, completed: false });
});

test.each([['NOT_ENROLLED'], ['PENDING_APPROVAL'], ['LEARN_WINDOW_EXPIRED']])('a learner without a usable enrolment (%s) gets 403 and nothing is listed', async (reason) => {
    findSectionEnrollment.mockResolvedValueOnce({ allowed: false, reason, enrollment: null });
    const response = await get();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe(reason);
    expect(prisma.section.findMany).not.toHaveBeenCalled();
});

test('an admin previews without progress and without an enrolment check', async () => {
    requireSession.mockResolvedValueOnce({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
    const body = await (await get()).json();
    expect(body.preview).toBe(true);
    expect(body.packages[0].progress).toBeNull();
    expect(findSectionEnrollment).not.toHaveBeenCalled();
});

test('an instructor previews only a course they created or teach; otherwise the learner rule applies', async () => {
    requireSession.mockResolvedValue({ session: { uid: 3, role: 'instructor', isAdmin: false }, response: null });
    prisma.course.findFirst.mockImplementation(async ({ where }) => (where.OR ? { id: 46n } : { id: 46n }));
    expect((await (await get()).json()).preview).toBe(true);
    prisma.course.findFirst.mockImplementation(async ({ where }) => (where.OR ? null : { id: 46n }));
    findSectionEnrollment.mockResolvedValueOnce({ allowed: false, reason: 'NOT_ENROLLED', enrollment: null });
    expect((await get()).status).toBe(403);
});

test.each(['abc', '0', '-1', '9'.repeat(20)])('a bad course id %p is 404', async (id) => {
    expect((await get(id)).status).toBe(404);
});

test('a missing or deleted course is 404', async () => {
    prisma.course.findFirst.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('COURSE_NOT_FOUND');
});

test('anonymous callers get the session response', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: new Response(null, { status: 401 }) });
    expect((await get()).status).toBe(401);
});

/** @jest-environment node */
jest.mock('@/lib/prisma', () => {
    const db = {
        course: { findFirst: jest.fn() },
        section: { findUnique: jest.fn(), findMany: jest.fn(), aggregate: jest.fn(), create: jest.fn(), update: jest.fn() },
        lessonPackage: { findFirst: jest.fn(), findUnique: jest.fn() },
        lessonProgress: { findUnique: jest.fn(), update: jest.fn() },
        enrollment: { findMany: jest.fn(), findFirst: jest.fn() },
        book: { findFirst: jest.fn() },
        learningProgress: { count: jest.fn(async () => 0), findMany: jest.fn(), upsert: jest.fn() },
        $queryRaw: jest.fn(),
        $executeRaw: jest.fn(),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
    setSectionSettings: jest.fn(),
    getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })),
}));
jest.mock('@/lib/learning/section-progress', () => ({
    ...jest.requireActual('@/lib/learning/section-progress'),
    recomputeLegacyCourse: jest.fn(async () => ({ completed: true, progressPercent: 100, certificate: null })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { getCourseCompatMaps } from '@/lib/server/compat-db';
import { POST, PUT } from './route';
import { recomputeLegacyCourse } from '@/lib/learning/section-progress';

const instructor = { uid: 3, role: 'instructor', isAdmin: false };
const section = { id: 71, courseId: 321, title: 'Section', sectionType: 'lesson', lessonPackageId: null, bookId: null, isActive: true, isPublic: false };
const projectedSection = { id: section.id, sectionType: section.sectionType, bookId: section.bookId };
const pkg = { id: 15, courseId: 321, createdById: 3, status: 'published' };
const book = { id: 21, createdById: 3, status: 'published', visibility: 'course_only', pdfPath: 'private.pdf', pageCount: 1 };
const request = (body, method = 'PUT') => new Request('http://localhost/api/courses/sections', {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const body = { id: 71, courseId: 321, name: 'Section' };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: instructor });
    prisma.course.findFirst.mockResolvedValue({ id: 321, organization_id: 8, createdById: 3 });
    prisma.section.findUnique.mockResolvedValue(section);
    prisma.section.aggregate.mockResolvedValue({ _max: { orderNo: 1 } });
    prisma.section.findMany.mockResolvedValue([]);
    let savedSection = section;
    const saveSection = async ({ data }) => {
        savedSection = { ...savedSection, ...data };
        return savedSection;
    };
    prisma.section.create.mockImplementation(saveSection);
    prisma.section.update.mockImplementation(saveSection);
    prisma.lessonPackage.findFirst.mockResolvedValue(pkg);
    prisma.lessonPackage.findUnique.mockResolvedValue({ courseId: 321 });
    prisma.enrollment.findMany.mockResolvedValue([]);
    prisma.enrollment.findFirst.mockResolvedValue(null);
    getCourseCompatMaps.mockResolvedValue({ autoApproveByCourseId: {} });
    prisma.learningProgress.findMany.mockResolvedValue([]);
    prisma.learningProgress.upsert.mockResolvedValue({});
    // Backfill candidates have an existing, completed package-progress row.
    const completedProgress = { currentPage: 1, completed: true, score: 100, quizAnswers: null };
    prisma.$queryRaw.mockImplementation(async (strings, id, courseId, sectionType, lessonPackageId, bookId) => {
        const sql = strings.join('?');
        if (sql.includes('FROM enrollments')) return [{ id }];
        if (sql === 'SELECT id FROM sections WHERE id = ? FOR UPDATE') {
            return savedSection.id === id ? [{ id }] : [];
        }
        if (sql.includes('FROM sections') && sql.endsWith('FOR UPDATE')) {
            const matchesBinding = savedSection.isActive && savedSection.id === id && savedSection.courseId === courseId &&
                savedSection.sectionType === sectionType && savedSection.lessonPackageId === lessonPackageId && savedSection.bookId === bookId;
            return matchesBinding ? [{ id: savedSection.id }] : [];
        }
        if (sql.includes('FROM lesson_progress')) return [completedProgress];
        throw new Error('Unexpected raw query in section tests');
    });
    prisma.lessonProgress.findUnique.mockResolvedValue({ quizAnswers: completedProgress.quizAnswers });
    prisma.lessonProgress.update.mockResolvedValue({});
    prisma.$executeRaw.mockResolvedValue(1);
    prisma.book.findFirst.mockResolvedValue(book);
});

test('PUT binds the published package and book, returns IDs, and audits the association', async () => {
    const response = await PUT(request({ ...body, lessonPackageId: 15, bookId: 21 }));
    expect(response.status).toBe(200);
    expect(prisma.section.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 71 }, data: expect.objectContaining({ lessonPackageId: 15, bookId: 21 }) }));
    const [sql, id] = prisma.$queryRaw.mock.calls[0] ?? [];
    expect(sql?.join('?')).toBe('SELECT id FROM sections WHERE id = ? FOR UPDATE');
    expect(id).toBe(71);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    const [lockOrder] = prisma.$queryRaw.mock.invocationCallOrder;
    expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(lockOrder);
    expect(lockOrder).toBeLessThan(prisma.section.findUnique.mock.invocationCallOrder[1]);
    expect(lockOrder).toBeLessThan(prisma.learningProgress.count.mock.invocationCallOrder[0]);
    const data = await response.json();
    expect(data.section).toMatchObject({ lessonPackageId: 15, bookId: 21 });
    expect(JSON.stringify(data)).not.toContain('private.pdf');
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entity: 'SECTION', details: expect.objectContaining({ lessonPackageId: 15, bookId: 21 }) }));
});

test('POST associates published companions when creating the section', async () => {
    const response = await POST(request({ courseId: 321, name: 'New', lessonPackageId: 15, bookId: 21 }, 'POST'));
    expect(response.status).toBe(200);
    expect(prisma.section.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lessonPackageId: 15, bookId: 21 }) }));
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', details: expect.objectContaining({ lessonPackageId: 15, bookId: 21 }) }));
});

test.each(['PUT', 'POST'])('F3: %s backfills active completed learners and reuses course completion', async (method) => {
    const active = { id: 11, courseId: 321, userId: 101, status: 'in_progress', progressPercent: 0 };
    // The database query filters pending, unenrolled and out-of-window rows
    // before projection, so only the eligible candidate is returned here.
    prisma.enrollment.findMany.mockResolvedValueOnce([active]);
    prisma.enrollment.findFirst.mockResolvedValue(active);
    prisma.section.findMany.mockResolvedValue([projectedSection]);
    const bind = () => (method === 'PUT' ? PUT : POST)(request({ ...body, lessonPackageId: 15 }, method));
    const response = await bind();
    expect(response.status).toBe(200);
    expect((await response.json()).packageCompletionBackfill).toEqual({ projected: 1, hasMore: false });
    expect(prisma.$queryRaw).toHaveBeenCalledWith(
        expect.arrayContaining([expect.stringContaining('SELECT id FROM sections')]),
        section.id, section.courseId, section.sectionType, pkg.id, section.bookId,
    );
    expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.learningProgress.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({ enrollmentId: active.id, sectionId: 71, status: 'completed' }),
    }));
    expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    expect(recomputeLegacyCourse).toHaveBeenCalledWith(expect.objectContaining({ userId: active.userId, courseId: 321 }));
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(prisma.lessonProgress.update).toHaveBeenCalledTimes(1);
    expect(prisma.lessonProgress.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId_packageId: { userId: active.userId, packageId: 15 } },
        data: { quizAnswers: expect.objectContaining({
            pendingProjection: { enrollmentId: String(active.id), revision: expect.any(String) },
        }) },
    }));
    const marker = prisma.lessonProgress.update.mock.calls[0][0].data.quizAnswers.pendingProjection;
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([active.userId, 15, marker.revision]);
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
            courseId: 321,
            status: { in: ['enrolled', 'in_progress', 'completed'] },
            organization_users: { users: { lessonProgress: { some: { packageId: 15, completed: true } } } },
            learning_progress: { none: { sectionId: 71, status: 'completed' } },
        }),
    }));
    const where = prisma.enrollment.findMany.mock.calls[0][0].where;
    const [completed, { AND: [approval, start, end] }] = where.OR;
    expect(completed).toEqual({ status: 'completed' });
    expect(approval.OR).toContainEqual({ courses: { OR: [{ compatAutoApprove: true }, { compatAutoApprove: null }] } });
    expect(start.OR).toEqual([
        { learningStartAt: { lte: expect.any(Date) } },
        { learningStartAt: null, OR: [{ cohort_id: null }, { cohorts: { OR: [{ start_at: null }, { start_at: { lte: expect.any(Date) } }] } }] },
    ]);
    expect(end.OR).toEqual([
        { learningEndAt: { gte: expect.any(Date) } },
        { learningEndAt: null, OR: [{ cohort_id: null }, { cohorts: { OR: [{ end_at: null }, { end_at: { gte: expect.any(Date) } }] } }] },
    ]);
    expect(prisma.enrollment.findFirst.mock.calls.every(([arg]) => arg.where.userId === active.userId)).toBe(true);
    if (method === 'PUT') {
        expect((await bind()).status).toBe(200);
        expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
        expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    }
    expect(writeAdminAudit).toHaveBeenCalledTimes(method === 'PUT' ? 2 : 1);
});

test('N1: bounds a bind to one projection and resumes using the last scanned enrollment ID', async () => {
    const candidates = Array.from({ length: 100 }, (_, index) => ({
        id: index + 1, courseId: 321, userId: index + 1000, status: 'in_progress',
    }));
    prisma.enrollment.findMany.mockImplementation(async ({ where, take }) =>
        candidates.filter((enrollment) => enrollment.id > (where.id?.gt || 0)).slice(0, take));
    prisma.enrollment.findFirst.mockImplementation(async ({ where }) =>
        candidates.find((enrollment) => enrollment.userId === where.userId));
    prisma.section.findMany.mockResolvedValue([projectedSection]);
    const response = await PUT(request({ ...body, lessonPackageId: 15 }));
    expect(response.status).toBe(200);
    expect((await response.json()).packageCompletionBackfill).toEqual({ projected: 1, hasMore: true, nextAfterId: '1' });
    expect(prisma.enrollment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.enrollment.findMany.mock.calls[0][0].take).toBe(2);
    expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(1);
    expect(recomputeLegacyCourse).toHaveBeenCalledTimes(1);
    expect(writeAdminAudit).toHaveBeenCalledTimes(1);
    prisma.section.findUnique.mockResolvedValue({ ...section, lessonPackageId: 15 });
    const continuation = await PUT(request({ ...body, lessonPackageId: 15, packageCompletionBackfillAfter: '1' }));
    expect(continuation.status).toBe(200);
    expect((await continuation.json()).packageCompletionBackfill).toEqual({ projected: 1, hasMore: true, nextAfterId: '2' });
    expect(prisma.enrollment.findMany.mock.calls[1][0].where.id).toEqual({ gt: 1 });
    expect(prisma.learningProgress.upsert).toHaveBeenCalledTimes(2);
});

test('N1: rechecks access if a candidate expires between lookup and projection', async () => {
    const expired = { id: 14, courseId: 321, userId: 104, status: 'in_progress', learningEndAt: new Date(0) };
    const next = { id: 15, courseId: 321, userId: 105, status: 'in_progress' };
    prisma.enrollment.findMany.mockResolvedValueOnce([expired, next]);
    prisma.enrollment.findFirst.mockResolvedValue(expired);
    prisma.section.findMany.mockResolvedValue([projectedSection]);
    const response = await PUT(request({ ...body, lessonPackageId: 15 }));
    expect(response.status).toBe(200);
    expect((await response.json()).packageCompletionBackfill).toEqual({ projected: 0, hasMore: true, nextAfterId: '14' });
    expect(prisma.learningProgress.upsert).not.toHaveBeenCalled();
    expect(recomputeLegacyCourse).not.toHaveBeenCalled();
});

test('F3: cursor cannot skip learners on the initial bind', async () => {
    const response = await PUT(request({ ...body, lessonPackageId: 15, packageCompletionBackfillAfter: '100' }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatchObject({ code: 'INVALID_ID', field: 'packageCompletionBackfillAfter' });
    expect(prisma.section.update).not.toHaveBeenCalled();
});

test('explicit null unbinds, omitted fields retain their current association', async () => {
    prisma.section.findUnique.mockResolvedValue({ ...section, lessonPackageId: 15, bookId: 21 });
    expect((await PUT(request({ ...body, lessonPackageId: null }))).status).toBe(200);
    const data = prisma.section.update.mock.calls[0][0].data;
    expect(data.lessonPackageId).toBeNull();
    expect(data).not.toHaveProperty('bookId');
    expect((await PUT(request({ ...body, bookId: null }))).status).toBe(200);
    expect(prisma.section.update.mock.calls[1][0].data.bookId).toBeNull();
    expect(prisma.lessonPackage.findFirst).not.toHaveBeenCalled();
    expect(prisma.book.findFirst).not.toHaveBeenCalled();
});

test.each([['lessonPackageId', '15'], ['bookId', 0], ['lessonPackageId', -1], ['bookId', 1.5], ['bookId', true]])('invalid %s value %p is a coded 400', async (field, value) => {
    const response = await PUT(request({ ...body, [field]: value }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatchObject({ code: 'INVALID_ID', field });
    expect(prisma.section.update).not.toHaveBeenCalled();
});

test.each([
    ['lessonPackage', { ...pkg, status: 'draft' }, 'lessonPackageId', 15, 409, 'PACKAGE_NOT_PUBLISHED'],
    ['lessonPackage', { ...pkg, courseId: 322 }, 'lessonPackageId', 15, 400, 'INVALID_COURSE'],
    ['lessonPackage', { ...pkg, createdById: 4 }, 'lessonPackageId', 15, 403, 'LESSON_PACKAGE_FORBIDDEN'],
    ['lessonPackage', null, 'lessonPackageId', 15, 404, 'LESSON_PACKAGE_NOT_FOUND'],
    ['book', { ...book, status: 'draft' }, 'bookId', 21, 409, 'BOOK_NOT_PUBLISHED'],
    ['book', { ...book, visibility: 'hidden' }, 'bookId', 21, 409, 'BOOK_NOT_PUBLISHED'],
    ['book', { ...book, createdById: 4 }, 'bookId', 21, 403, 'BOOK_FORBIDDEN'],
    ['book', null, 'bookId', 21, 404, 'BOOK_NOT_FOUND'],
])('validates %s association before writing (%s)', async (model, record, field, value, status, code) => {
    prisma[model].findFirst.mockResolvedValue(record);
    const response = await PUT(request({ ...body, [field]: value }));
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
    expect(prisma.section.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('the section course ownership is checked before companion lookup (H2)', async () => {
    prisma.section.findUnique.mockResolvedValue({ ...section, courseId: 322 });
    prisma.course.findFirst.mockResolvedValue({ id: 322, organization_id: 8, createdById: 4 });
    expect((await PUT(request({ ...body, lessonPackageId: 15 }))).status).toBe(403);
    expect(prisma.lessonPackage.findFirst).not.toHaveBeenCalled();
    expect(prisma.section.update).not.toHaveBeenCalled();
});

test('admins may associate a published companion created by another instructor', async () => {
    requireSession.mockResolvedValue({ session: { ...instructor, uid: 9, role: 'admin', isAdmin: true } });
    expect((await PUT(request({ ...body, lessonPackageId: 15, bookId: 21 }))).status).toBe(200);
    expect(prisma.section.update.mock.calls[0][0].data).toMatchObject({ lessonPackageId: 15, bookId: 21 });
});

test('a concurrent bind conflict retains the coded SECTION_BUSY response', async () => {
    prisma.$transaction.mockRejectedValueOnce({ code: 'P2034' });
    const response = await PUT(request({ ...body, lessonPackageId: 15 }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('SECTION_BUSY');
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('a lock wait timeout inside the rebind returns SECTION_BUSY before counting progress', async () => {
    prisma.$queryRaw.mockRejectedValueOnce({ code: 'P2010', meta: { code: '1205' } });
    const response = await PUT(request({ ...body, lessonPackageId: 15 }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('SECTION_BUSY');
    expect(prisma.learningProgress.count).not.toHaveBeenCalled();
    expect(prisma.section.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('foreign-key constraint and disappearing section give coded errors', async () => {
    prisma.section.update.mockRejectedValueOnce({ code: 'P2003', message: 'private db message' });
    let response = await PUT(request({ ...body, lessonPackageId: 15 }));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('NOT_FOUND');
    prisma.section.update.mockRejectedValueOnce({ code: 'P2025' });
    response = await PUT(request(body));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('SECTION_NOT_FOUND');
});

test.each([
    [{ lessonPackageId: 14 }, { lessonPackageId: 15 }],
    [{ bookId: 20 }, { bookId: 21 }],
    [{ bookId: 20 }, { bookId: null }],
])('refuses a binding change after any saved section progress (%j)', async (before, after) => {
    prisma.section.findUnique.mockResolvedValue({ ...section, ...before });
    prisma.learningProgress.count.mockResolvedValueOnce(1);
    const response = await PUT(request({ ...body, ...after }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('SECTION_REBIND_HAS_PROGRESS');
    expect(prisma.learningProgress.count).toHaveBeenCalledWith({ where: { sectionId: 71 } });
    expect(prisma.section.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('allows a same-package update without checking for or resetting existing progress', async () => {
    prisma.section.findUnique.mockResolvedValue({ ...section, lessonPackageId: 15n });
    expect((await PUT(request({ ...body, lessonPackageId: 15 }))).status).toBe(200);
    expect(prisma.learningProgress.count).not.toHaveBeenCalled();
});

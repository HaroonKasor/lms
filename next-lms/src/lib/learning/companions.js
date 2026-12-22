import prisma from '@/lib/prisma';
import { bookError } from '@/lib/books/errors';
import { findSectionEnrollment } from '@/lib/learning/section-progress';

// A course's companions for the player's lesson panel (Phase 6 gap 1): the
// lesson packages and books bound to its sections (and books bound to the
// course itself), with the learner's own progress. Replaces the player's
// direct-Prisma stopgap (src/components/player/companions.js).

const MAX_ITEMS = 50;
const ACCESS_MESSAGES = {
    NOT_ENROLLED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อน',
    NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
    PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
    LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
    LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
};

/** Admins and the course's own or assigned instructors preview (no progress), as the player allows. */
async function canPreview(session, courseId, db) {
    if (session?.isAdmin) return true;
    if (String(session?.role || '').toLowerCase() !== 'instructor') return false;
    const course = await db.course.findFirst({
        where: { id: courseId, OR: [{ createdById: session.uid }, { course_instructors: { some: { userId: session.uid } } }] },
        select: { id: true },
    });
    return Boolean(course);
}

const readableBook = (book) => book && book.status === 'published' && !book.deletedAt && book.visibility !== 'hidden' && Number(book.pageCount) > 0;

export async function courseCompanions({ session, courseId, db = prisma }) {
    if (!Number.isSafeInteger(courseId) || courseId <= 0) throw bookError('COURSE_NOT_FOUND', 'ไม่พบหลักสูตร', 404);
    const course = await db.course.findFirst({ where: { id: courseId, deletedAt: null }, select: { id: true } });
    if (!course) throw bookError('COURSE_NOT_FOUND', 'ไม่พบหลักสูตร', 404);

    let enrollment = null;
    const preview = await canPreview(session, courseId, db);
    if (!preview) {
        const access = await findSectionEnrollment({ userId: session.uid, courseId, db });
        if (!access.allowed) throw bookError(access.reason in ACCESS_MESSAGES ? access.reason : 'FORBIDDEN', ACCESS_MESSAGES[access.reason] || 'ต้องลงทะเบียนหลักสูตรนี้ก่อน', 403);
        enrollment = access.enrollment;
    }

    const bookSelect = { id: true, title: true, status: true, visibility: true, deletedAt: true, pageCount: true };
    const [sections, bound] = await Promise.all([
        db.section.findMany({
            // Also read the media projection section: its order anchors all
            // player clips between section-bound companions.
            where: { courseId, isActive: true },
            orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
            take: MAX_ITEMS,
            select: {
                id: true, orderNo: true, sectionType: true,
                lessonPackage: { select: { id: true, courseId: true, title: true, status: true, deletedAt: true, publishedSnapshot: true, _count: { select: { pages: true } } } },
                book: { select: bookSelect },
            },
        }),
        db.bookCourse.findMany({ where: { courseId }, take: MAX_ITEMS, select: { book: { select: bookSelect } } }),
    ]);

    const packages = new Map();
    const books = new Map();
    for (const section of sections) {
        const p = section.lessonPackage;
        if (p && p.status === 'published' && !p.deletedAt && Number(p.courseId) === courseId && !packages.has(Number(p.id))) {
            const snapshot = Array.isArray(p.publishedSnapshot?.pages) ? p.publishedSnapshot : null;
            packages.set(Number(p.id), {
                id: Number(p.id),
                title: snapshot?.title || p.title,
                pageCount: snapshot ? snapshot.pages.length : Number(p._count?.pages || 0),
                sectionId: Number(section.id),
                order: section.orderNo,
                progress: null,
            });
        }
        if (readableBook(section.book) && !books.has(Number(section.book.id))) {
            books.set(Number(section.book.id), { id: Number(section.book.id), title: section.book.title, pageCount: Number(section.book.pageCount), sectionId: Number(section.id), order: section.orderNo, progress: null });
        }
    }
    for (const row of bound) {
        if (readableBook(row.book) && !books.has(Number(row.book.id))) {
            books.set(Number(row.book.id), { id: Number(row.book.id), title: row.book.title, pageCount: Number(row.book.pageCount), sectionId: null, order: null, progress: null });
        }
    }

    if (enrollment) {
        const packageIds = [...packages.keys()];
        const bookIds = [...books.keys()];
        const sectionIds = [...books.values()].filter((b) => b.sectionId).map((b) => b.sectionId);
        const [packageRows, bookRows, sectionRows] = await Promise.all([
            packageIds.length ? db.lessonProgress.findMany({ where: { userId: session.uid, packageId: { in: packageIds } }, select: { packageId: true, currentPage: true, completed: true, score: true } }) : [],
            bookIds.length ? db.bookProgress.findMany({ where: { userId: session.uid, bookId: { in: bookIds } }, select: { bookId: true, lastPage: true } }) : [],
            sectionIds.length ? db.learningProgress.findMany({ where: { enrollmentId: enrollment.id, sectionId: { in: sectionIds } }, select: { sectionId: true, status: true } }) : [],
        ]);
        for (const row of packageRows) {
            const item = packages.get(Number(row.packageId));
            if (item) item.progress = { currentPage: Math.min(Math.max(1, row.currentPage), Math.max(1, item.pageCount)), completed: Boolean(row.completed), score: row.score === null ? null : Number(row.score) };
        }
        const doneSections = new Set(sectionRows.filter((row) => String(row.status) === 'completed').map((row) => Number(row.sectionId)));
        const lastPages = new Map(bookRows.map((row) => [Number(row.bookId), Number(row.lastPage)]));
        for (const item of books.values()) {
            const lastPage = lastPages.get(item.id) ?? null;
            // A section book completes by the section rule (time + last page); a
            // course-level book has no section, so reaching its last page counts.
            const completed = item.sectionId ? doneSections.has(item.sectionId) : lastPage !== null && lastPage >= item.pageCount;
            item.progress = { lastPage, completed };
        }
        for (const item of packages.values()) if (!item.progress) item.progress = { currentPage: 1, completed: false, score: null };
    }

    // The first non-quiz, non-companion section projects the media player's
    // clips. This scalar is intentionally the only media-section detail sent.
    const clipsOrder = sections.find((section) => String(section.sectionType || '').toLowerCase() !== 'quiz' && !section.lessonPackage && !section.book)?.orderNo ?? null;
    return { courseId, preview, packages: [...packages.values()], books: [...books.values()], clipsOrder };
}

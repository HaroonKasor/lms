import prisma from '@/lib/prisma';
import { findSectionEnrollment } from '@/lib/learning/section-progress';

export function privileged(session) { return Boolean(session?.isAdmin); }

/**
 * A learner may read a published book that is public to learners, or a
 * course_only book of a course they may currently learn in: the same rule as
 * the player and section beacons (approved, inside the learning window;
 * pending/rejected/outside the window → no; QA round 3 N5).
 */
export async function canReadBook({ book, userId, session, db = prisma }) {
    if (!book || book.deletedAt) return false;
    if (privileged(session) || Number(book.createdById) === Number(userId)) return true;
    if (String(session?.role || '').toLowerCase() !== 'learner') return false;
    if (book.status !== 'published' || book.visibility === 'hidden') return false;
    if (book.visibility === 'public_learners') return true;
    const bindings = await db.bookCourse.findMany({ where: { bookId: book.id }, select: { courseId: true } });
    for (const binding of bindings) {
        const access = await findSectionEnrollment({ userId, courseId: binding.courseId, db });
        if (access.allowed) return true;
    }
    return false;
}

export async function isBookOwner(bookId, session, db = prisma) {
    const book = await db.book.findFirst({ where: { id: bookId, deletedAt: null }, select: { id: true, createdById: true } });
    return { book, allowed: Boolean(book && (session?.isAdmin || Number(book.createdById) === Number(session?.uid))) };
}

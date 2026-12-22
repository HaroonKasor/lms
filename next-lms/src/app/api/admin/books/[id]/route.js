import prisma from '@/lib/prisma';
import { adminBookRequest, auditBook, ownedBook } from '@/lib/books/admin';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { ADMIN_BOOK_SELECT, mapAdminBook, validateBookInput } from '@/lib/books/service';

export async function GET(request, { params }) {
    try {
        const ctx = await adminBookRequest(request);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const owned = await ownedBook(Number(id), ctx.session);
        const book = await prisma.book.findUnique({ where: { id: owned.id }, select: ADMIN_BOOK_SELECT });
        return Response.json({ book: mapAdminBook(book) });
    } catch (error) {
        return bookJsonError(error);
    }
}

export async function PATCH(request, { params }) {
    try {
        const ctx = await adminBookRequest(request, true);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const owned = await ownedBook(Number(id), ctx.session);
        const data = validateBookInput(ctx.body, true);
        // Publishing goes through the same rule as POST .../publish: a PDF first.
        if (data.status === 'published' && !(owned.pdfPath && owned.pageCount > 0)) throw bookError('PDF_REQUIRED', 'ต้องอัปโหลดไฟล์ PDF ก่อนเผยแพร่', 409);
        const book = await prisma.book.update({ where: { id: owned.id }, data, select: ADMIN_BOOK_SELECT });
        await auditBook(ctx.session, 'UPDATE', book.id, 'แก้ไขหนังสือ');
        return Response.json({ book: mapAdminBook(book) });
    } catch (error) {
        return bookJsonError(error);
    }
}

/**
 * Soft delete. Refused while the book is bound to a course, directly
 * (book_courses) or through a course section: 409 BOOK_IN_USE with the
 * course ids (Phase 6 gap 2). Unbind it first.
 */
export async function DELETE(request, { params }) {
    try {
        const ctx = await adminBookRequest(request);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const book = await ownedBook(Number(id), ctx.session);
        const [bound, sections] = await Promise.all([
            prisma.bookCourse.findMany({ where: { bookId: book.id }, select: { courseId: true } }),
            prisma.section.findMany({ where: { bookId: book.id }, select: { courseId: true } }),
        ]);
        const courseIds = [...new Set([...bound, ...sections].map((row) => Number(row.courseId)))].sort((a, b) => a - b);
        if (courseIds.length) throw bookError('BOOK_IN_USE', 'หนังสือนี้ถูกใช้ในหลักสูตรอยู่ ยกเลิกการผูกก่อนจึงจะลบได้', 409, { courseIds });
        await prisma.book.update({ where: { id: book.id }, data: { deletedAt: new Date() } });
        await auditBook(ctx.session, 'DELETE', book.id, 'ย้ายหนังสือไปถังขยะ');
        return new Response(null, { status: 204 });
    } catch (error) {
        return bookJsonError(error);
    }
}

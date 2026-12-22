import prisma from '@/lib/prisma';
import { adminBookRequest, auditBook } from '@/lib/books/admin';
import { bookJsonError } from '@/lib/books/errors';
import { ADMIN_BOOK_SELECT, mapAdminBook, validateBookInput } from '@/lib/books/service';

/** GET /api/admin/books: the caller's books (admin: all), newest edit first. */
export async function GET(request) {
    try {
        const ctx = await adminBookRequest(request);
        if (ctx.response) return ctx.response;
        const where = { deletedAt: null, ...(!ctx.session.isAdmin ? { createdById: ctx.session.uid } : {}) };
        const books = await prisma.book.findMany({ where, select: ADMIN_BOOK_SELECT, orderBy: { updatedAt: 'desc' } });
        return Response.json({ books: books.map(mapAdminBook) });
    } catch (error) {
        return bookJsonError(error);
    }
}

export async function POST(request) {
    try {
        const ctx = await adminBookRequest(request, true);
        if (ctx.response) return ctx.response;
        const data = validateBookInput(ctx.body);
        // A new book is a draft with no file: the PDF and cover come only from
        // POST /api/admin/books/:id/upload (QA round 3 N4).
        const book = await prisma.book.create({ data: { ...data, status: 'draft', pdfPath: '', coverPath: null, pageCount: 0, createdById: ctx.session.uid }, select: ADMIN_BOOK_SELECT });
        await auditBook(ctx.session, 'CREATE', book.id, 'สร้างหนังสือ');
        return Response.json({ book: mapAdminBook(book) }, { status: 201 });
    } catch (error) {
        return bookJsonError(error);
    }
}

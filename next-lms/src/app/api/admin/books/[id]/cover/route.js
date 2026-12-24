import fs from 'fs';
import prisma from '@/lib/prisma';
import { adminBookRequest, auditBook, ownedBook } from '@/lib/books/admin';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { resolveBookPath } from '@/lib/books/storage';

/**
 * DELETE /api/admin/books/:id/cover: removes the cover (Phase 6 gap 2). The
 * row is cleared first; the file is then removed best-effort (the disk cleanup
 * job catches anything left). No cover → 404 COVER_NOT_FOUND.
 */
export async function DELETE(request, { params }) {
    try {
        const ctx = await adminBookRequest(request);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const bookId = /^\d+$/.test(String(id)) ? Number(id) : -1;
        const book = await ownedBook(bookId, ctx.session);
        if (!book.coverPath) throw bookError('COVER_NOT_FOUND', 'หนังสือนี้ไม่มีรูปปก', 404);
        // Compare the exact cover reference so a concurrent delete or replacement
        // cannot clear another request's upload or produce a second audit entry.
        const cleared = await prisma.book.updateMany({
            where: {
                id: book.id, deletedAt: null, coverPath: book.coverPath,
                ...(!ctx.session.isAdmin ? { createdById: ctx.session.uid } : {}),
            },
            data: { coverPath: null },
        });
        if (cleared.count === 0) {
            const latest = await ownedBook(bookId, ctx.session);
            if (!latest.coverPath) throw bookError('COVER_NOT_FOUND', 'หนังสือนี้ไม่มีรูปปก', 404);
            throw bookError('COVER_CHANGED', 'รูปปกถูกแก้ไขระหว่างดำเนินการ กรุณาลองใหม่', 409);
        }
        try {
            await fs.promises.unlink(resolveBookPath(book.coverPath));
        } catch {
            // Already gone or not removable now: scripts/cleanup-phase6-files.mjs handles it.
        }
        await auditBook(ctx.session, 'DELETE_COVER', book.id, 'ลบรูปปกหนังสือ');
        return new Response(null, { status: 204 });
    } catch (error) {
        if (error?.code === 'P2025') return bookJsonError(bookError('BOOK_NOT_FOUND', 'ไม่พบหนังสือ', 404));
        if (error?.code === 'P2034') return bookJsonError(bookError('COVER_CHANGED', 'รูปปกถูกแก้ไขระหว่างดำเนินการ กรุณาลองใหม่', 409));
        return bookJsonError(error);
    }
}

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
        const book = await ownedBook(Number(id), ctx.session);
        if (!book.coverPath) throw bookError('COVER_NOT_FOUND', 'หนังสือนี้ไม่มีรูปปก', 404);
        await prisma.book.update({ where: { id: book.id }, data: { coverPath: null } });
        try {
            await fs.promises.unlink(resolveBookPath(book.coverPath));
        } catch {
            // Already gone or not removable now: scripts/cleanup-phase6-files.mjs handles it.
        }
        await auditBook(ctx.session, 'DELETE_COVER', book.id, 'ลบรูปปกหนังสือ');
        return new Response(null, { status: 204 });
    } catch (error) {
        return bookJsonError(error);
    }
}

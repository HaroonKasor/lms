import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { bookJsonError } from '@/lib/books/errors';
import { mapBook, readableBook } from '@/lib/books/service';

export async function GET(request, { params }) {
  try { const { session, response } = await requireSession(request); if (response) return response; const { id } = await params; const book = await readableBook(Number(id), session);
    const sectionQuery = typeof prisma.section?.findMany === 'function' ? prisma.section.findMany({ where: { bookId: book.id }, select: { title: true, orderNo: true }, orderBy: [{ orderNo: 'asc' }, { id: 'asc' }], take: 1 }) : Promise.resolve([]);
    const [progress, bookmarks, sections] = await Promise.all([prisma.bookProgress.findUnique({ where: { userId_bookId: { userId: session.uid, bookId: book.id } }, select: { lastPage: true, updatedAt: true } }), prisma.bookBookmark.findMany({ where: { userId: session.uid, bookId: book.id }, select: { page: true, note: true, createdAt: true }, orderBy: { page: 'asc' } }), sectionQuery]);
    return Response.json({ book: mapBook(book), progress, bookmarks: bookmarks.map((bookmark) => ({ ...bookmark, chapterTitle: sections[0]?.title || null })), toc: [] });
  } catch (error) { return bookJsonError(error); }
}

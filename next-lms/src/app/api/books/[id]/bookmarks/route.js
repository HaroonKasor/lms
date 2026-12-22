import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { readJsonBody } from '@/lib/server/request-validation';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { page, readableBook } from '@/lib/books/service';

export async function POST(request, { params }) {
  try { const { session, response } = await requireSession(request); if (response) return response; const { id } = await params; const book = await readableBook(Number(id), session); const parsed = await readJsonBody(request); if (parsed.response) return parsed.response; const note = parsed.data.note; if (note !== undefined && (typeof note !== 'string' || note.length > 200)) throw bookError('INVALID_NOTE', 'หมายเหตุต้องไม่เกิน 200 ตัวอักษร'); const bookmarkPage = page(parsed.data.page, book.pageCount); const count = await prisma.bookBookmark.count({ where: { userId: session.uid, bookId: book.id } }); const exists = await prisma.bookBookmark.findUnique({ where: { userId_bookId_page: { userId: session.uid, bookId: book.id, page: bookmarkPage } } }); if (!exists && count >= 100) throw bookError('BOOKMARK_LIMIT', 'บันทึกหน้าได้ไม่เกิน 100 หน้า'); const bookmark = await prisma.bookBookmark.upsert({ where: { userId_bookId_page: { userId: session.uid, bookId: book.id, page: bookmarkPage } }, create: { userId: session.uid, bookId: book.id, page: bookmarkPage, note: note || null }, update: { note: note || null } }); return Response.json({ bookmark }, { status: exists ? 200 : 201 });
  } catch (error) { return bookJsonError(error); }
}

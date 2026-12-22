import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { mapBook, BOOK_SELECT } from '@/lib/books/service';
import { bookJsonError } from '@/lib/books/errors';
import { canReadBook } from '@/lib/books/access';

export async function GET(request) {
  try {
    const { session, response } = await requireSession(request); if (response) return response;
    const { searchParams } = new URL(request.url); const query = String(searchParams.get('query') || '').trim(); const category = String(searchParams.get('category') || '').trim();
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1); const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 20) || 20));
    const visibility = session.isAdmin ? {} : { status: 'published', visibility: { in: ['public_learners', 'course_only'] } };
    const where = { deletedAt: null, ...visibility, ...(query ? { OR: [{ title: { contains: query } }, { author: { contains: query } }] } : {}), ...(category ? { category } : {}) };
    const rows = await prisma.book.findMany({ where, select: { ...BOOK_SELECT, progress: { where: { userId: session.uid }, select: { lastPage: true, updatedAt: true } }, courses: { select: { courseId: true } } }, orderBy: { updatedAt: 'desc' } });
    const permitted = []; for (const row of rows) {
      if (session.isAdmin || row.visibility === 'public_learners' || Number(row.createdById) === Number(session.uid)) permitted.push(row);
      // course_only: the learning-access rule (pending / rejected / outside the window → hidden; N5).
      else if (await canReadBook({ book: row, userId: session.uid, session })) permitted.push(row);
    }
    return Response.json({ items: permitted.slice((page - 1) * limit, page * limit).map((row) => ({ ...mapBook(row), progress: row.progress[0] || null })), page, limit, total: permitted.length });
  } catch (error) { return bookJsonError(error); }
}

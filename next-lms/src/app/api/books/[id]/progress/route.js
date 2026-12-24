import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { progressUnavailableResponse } from '@/lib/question-bank/errors';
import { bookJsonError } from '@/lib/books/errors';
import { page, readableBook } from '@/lib/books/service';

export async function PUT(request, { params }) {
  try { const { session, response } = await requireSession(request); if (response) return response; const { id } = await params; const book = await readableBook(Number(id), session); const rate = takeRateLimitToken({ key: `book-progress:${session.uid}:${book.id}`, windowMs: 60000, maxAttempts: 20 }); if (!rate.allowed) return Response.json({ error: { code: 'RATE_LIMITED', message: 'บันทึกความคืบหน้าบ่อยเกินไป กรุณารอสักครู่' } }, { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } });
    const parsed = await readJsonBody(request); if (parsed.response) return parsed.response; if (Object.keys(parsed.data).length !== 1) throw Object.assign(new Error('ข้อมูลความคืบหน้าไม่ถูกต้อง'), { code: 'INVALID_PROGRESS', status: 400 }); const lastPage = page(parsed.data.page, book.pageCount); const progress = await prisma.bookProgress.upsert({ where: { userId_bookId: { userId: session.uid, bookId: book.id } }, create: { userId: session.uid, bookId: book.id, lastPage }, update: { lastPage } }); return Response.json({ progress });
  } catch (error) { return progressUnavailableResponse(error, 'books/progress') || bookJsonError(error); }
}

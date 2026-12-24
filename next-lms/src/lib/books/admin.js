import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError } from './errors';

export async function adminBookRequest(request, body = false) { const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true }); if (auth.response) return { response: auth.response }; if (!body) return { session: auth.session }; const parsed = await readJsonBody(request); return parsed.response ? { response: parsed.response } : { session: auth.session, body: parsed.data }; }
export async function ownedBook(id, session, db = prisma) { if (!Number.isSafeInteger(id) || id <= 0) throw bookError('BOOK_NOT_FOUND', 'ไม่พบหนังสือ', 404); const book = await db.book.findFirst({ where: { id, deletedAt: null }, select: { id: true, createdById: true, title: true, pageCount: true, status: true, visibility: true, pdfPath: true, coverPath: true } }); if (!book) throw bookError('BOOK_NOT_FOUND', 'ไม่พบหนังสือ', 404); if (!session.isAdmin && Number(book.createdById) !== Number(session.uid)) throw bookError('BOOK_FORBIDDEN', 'คุณจัดการได้เฉพาะหนังสือของตนเอง', 403); return book; }
export async function auditBook(session, action, id, message, details = null) { await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action, entity: 'BOOK', entityId: id, message, details }); }

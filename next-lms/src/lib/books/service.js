import prisma from '@/lib/prisma';
import { bookError, positiveId } from './errors';
import { canReadBook } from './access';

export const BOOK_SELECT = { id: true, title: true, author: true, description: true, category: true, language: true, coverPath: true, pageCount: true, visibility: true, status: true, createdById: true, createdAt: true, updatedAt: true };
// Admin payload extras (Phase 6 gap 2): the PDF's size and its sanitised upload name.
export const ADMIN_BOOK_SELECT = { ...BOOK_SELECT, pdfSize: true, pdfOriginalName: true, courses: { select: { courseId: true } }, sections: { select: { courseId: true } } };
// Explicit allowlist: storage names (pdfPath, coverPath) are never returned (QA round 3 N4).
export const mapBook = (row) => row && ({
  id: Number(row.id),
  title: row.title,
  author: row.author,
  description: row.description ?? null,
  category: row.category ?? null,
  pageCount: Number(row.pageCount || 0),
  visibility: row.visibility,
  status: row.status,
  createdById: Number(row.createdById),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  hasPdf: Number(row.pageCount || 0) > 0,
  coverUrl: row.coverPath ? `/api/books/${Number(row.id)}/cover` : null,
  language: row.language ?? null,
});
/** Admin view: never a storage name; `originalFileName` was sanitised on upload. */
export const mapAdminBook = (row) => row && ({
  ...mapBook(row),
  fileSize: row.pdfSize === null || row.pdfSize === undefined ? null : Number(row.pdfSize),
  originalFileName: row.pdfOriginalName ?? null,
  courseIds: (row.courses || []).map((course) => Number(course.courseId)),
  // `usedIn` includes both direct bindings and section-bound readers.
  usedIn: [...new Set([...(row.courses || []), ...(row.sections || [])].map((course) => Number(course.courseId)))].sort((a, b) => a - b),
});
export function page(value, pageCount) { if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > pageCount) throw bookError('INVALID_PAGE', `หน้าต้องอยู่ระหว่าง 1 ถึง ${pageCount}`); return value; }
export async function readableBook(id, session, db = prisma) {
  const book = await db.book.findFirst({ where: { id: positiveId(id), deletedAt: null }, include: { courses: { select: { courseId: true } } } });
  if (!book) throw bookError('BOOK_NOT_FOUND', 'ไม่พบหนังสือ', 404);
  if (!await canReadBook({ book, userId: session.uid, session, db })) throw bookError('BOOK_FORBIDDEN', 'คุณไม่มีสิทธิ์อ่านหนังสือนี้', 403);
  return book;
}
// The Markdown sanitiser lives in ./markdown-text (pure, also used by scripts).
export { sanitizeMarkdown } from './markdown-text';
const BOOK_FIELDS = new Set(['title', 'author', 'description', 'category', 'visibility', 'status', 'language']);
const LANGUAGES = new Set(['th', 'en']);
// Set only by the server from a validated upload (QA round 3 N4).
const SERVER_FIELDS = new Set(['pdfPath', 'pageCount', 'coverPath']);
export function validateBookInput(body, partial = false) {
  for (const key of Object.keys(body || {})) {
    if (SERVER_FIELDS.has(key)) throw bookError('FIELD_SERVER_ONLY', 'ไฟล์ PDF จำนวนหน้า และรูปปกตั้งได้จากการอัปโหลดเท่านั้น', 400, { field: key });
    if (!BOOK_FIELDS.has(key)) throw bookError('INVALID_BOOK', 'มีข้อมูลที่ไม่รองรับ', 400, { field: key });
  }
  for (const key of BOOK_FIELDS) if (body[key] !== undefined && body[key] !== null && typeof body[key] !== 'string') throw bookError('INVALID_BOOK', 'ข้อมูลหนังสือไม่ถูกต้อง', 400, { field: key });
  const out = {}; for (const key of ['title', 'author', 'description', 'category', 'visibility', 'status', 'language']) if (body[key] !== undefined) out[key] = typeof body[key] === 'string' ? body[key].trim() : body[key];
  // Optional language (Figma "ภาษา"): th, en, or null to clear.
  if (out.language !== undefined && out.language !== null && !LANGUAGES.has(out.language)) throw bookError('INVALID_LANGUAGE', 'ภาษาต้องเป็น th หรือ en', 400, { field: 'language' });
  if (!partial && (!out.title || !out.author)) throw bookError('INVALID_BOOK', 'ต้องระบุชื่อหนังสือและผู้เขียน');
  if (out.title && out.title.length > 255 || out.author && out.author.length > 255 || out.category && out.category.length > 120) throw bookError('INVALID_BOOK', 'ข้อมูลหนังสือยาวเกินกำหนด');
  if (out.visibility && !['public_learners','course_only','hidden'].includes(out.visibility)) throw bookError('INVALID_VISIBILITY', 'การมองเห็นไม่ถูกต้อง');
  if (out.status && !['draft','published'].includes(out.status)) throw bookError('INVALID_STATUS', 'สถานะไม่ถูกต้อง'); return out;
}

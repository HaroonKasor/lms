import fs from 'fs';
import { Readable } from 'stream';
import { requireSession } from '@/lib/server/auth';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { readableBook } from '@/lib/books/service';
import { imageContentTypeFromFile, resolveBookPath } from '@/lib/books/storage';

export async function GET(request, { params }) { try { const { session, response } = await requireSession(request); if (response) return response; const { id } = await params; const book = await readableBook(Number(id), session); if (!book.coverPath) throw bookError('COVER_NOT_FOUND', 'ไม่พบรูปปก', 404); const file = resolveBookPath(book.coverPath); const stat = await fs.promises.stat(file).catch(() => null); if (!stat?.isFile()) throw bookError('COVER_NOT_FOUND', 'ไม่พบรูปปก', 404); const type = await imageContentTypeFromFile(file); if (!type) throw bookError('INVALID_COVER', 'รูปปกไม่ถูกต้อง', 404); return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private' } }); } catch (error) { return bookJsonError(error); } }

import fs from 'fs';
import { Readable } from 'stream';
import { requireSession } from '@/lib/server/auth';
import { parseRangeHeader } from '@/lib/media/range';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { readableBook } from '@/lib/books/service';
import { resolveBookPath } from '@/lib/books/storage';

export async function GET(request, { params }) {
  try { const { session, response } = await requireSession(request); if (response) return response; const { id } = await params; const book = await readableBook(Number(id), session); if (!book.pdfPath || !(book.pageCount > 0)) throw bookError('BOOK_FILE_NOT_FOUND', 'ไม่พบไฟล์หนังสือ', 404); const file = resolveBookPath(book.pdfPath); const stat = await fs.promises.stat(file).catch(() => null); if (!stat?.isFile()) throw bookError('BOOK_FILE_NOT_FOUND', 'ไม่พบไฟล์หนังสือ', 404); const size = stat.size; const rangeHeader = request.headers.get('range'); const base = { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private', 'Accept-Ranges': 'bytes' };
    if (!rangeHeader) return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { ...base, 'Content-Length': String(size) } });
    const range = parseRangeHeader(rangeHeader, size); if (!range) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start: range.start, end: range.end })), { status: 206, headers: { ...base, 'Content-Length': String(range.length), 'Content-Range': `bytes ${range.start}-${range.end}/${size}` } });
  } catch (error) { return bookJsonError(error); }
}

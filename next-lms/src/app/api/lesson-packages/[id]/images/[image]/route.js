import fs from 'fs';
import { Readable } from 'stream';
import { requireSession } from '@/lib/server/auth';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { imageContentTypeFromFile, resolveBookPath } from '@/lib/books/storage';
import { readablePackageImage } from '@/lib/lesson-packages/service';

export async function GET(request, { params }) {
  try {
    const { session, response } = await requireSession(request); if (response) return response;
    const { id, image } = await params;
    await readablePackageImage(Number(id), image, session);
    const file = resolveBookPath(image);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) throw bookError('IMAGE_NOT_FOUND', 'ไม่พบรูปภาพ', 404);
    const type = await imageContentTypeFromFile(file);
    if (!type) throw bookError('INVALID_IMAGE', 'รูปภาพไม่ถูกต้อง', 404);
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private' } });
  } catch (error) { return bookJsonError(error); }
}

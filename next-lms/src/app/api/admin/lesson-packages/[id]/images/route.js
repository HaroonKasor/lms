import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { bookCoverLimit, promoteParsedUpload } from '@/lib/books/storage';
import { parseMultipartFiles } from '@/lib/books/multipart';
import { ownedPackage } from '@/lib/lesson-packages/service';

export async function POST(request, { params }) { try { const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true }); if (auth.response) return auth.response; const { id } = await params; const pkg = await ownedPackage(Number(id), auth.session); const parsed = await parseMultipartFiles(request, { parts: { image: { maxBytes: bookCoverLimit() } }, maxBodyBytes: bookCoverLimit() + 1024 * 1024 }); try { const image = parsed.uploads.image; if (!image) throw bookError('FILE_REQUIRED', 'ต้องเลือกรูปภาพ'); const upload = await promoteParsedUpload(image, 'cover'); await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'UPLOAD', entity: 'LESSON_PACKAGE_IMAGE', entityId: pkg.id, message: 'อัปโหลดรูปบทเรียน' }); return Response.json({ imageRef: upload.path }, { status: 201 }); } finally { await parsed.cleanup(); } } catch (error) { return bookJsonError(error); } }

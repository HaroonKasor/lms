import { mkdir, writeFile } from 'fs/promises';
import { readMultipartForm } from '@/lib/server/request-validation';
import path from 'path';
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { getCoverImageStoragePath, MAX_COVER_IMAGE_BYTES, validateCoverUpload } from '@/lib/course-authoring/cover';
import { sniffImageType } from '@/lib/course-authoring/cover-url';
import { authoringError } from '@/lib/course-authoring/rules';
import { respondAuthoringError } from '@/lib/course-authoring/route-utils';

export const runtime = 'nodejs';

/** Uploads an authoring cover to private storage, checking size before buffering. */
export async function POST(request) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const contentType = String(request.headers.get('content-type') || '').toLowerCase();
        if (!contentType.startsWith('multipart/form-data')) {
            throw authoringError('INVALID_COVER_IMAGE', 'Cover upload must be multipart form data.', 'coverImage');
        }
        const contentLength = Number(request.headers.get('content-length'));
        if (Number.isFinite(contentLength) && contentLength > MAX_COVER_IMAGE_BYTES + 16_384) {
            throw authoringError('COVER_IMAGE_TOO_LARGE', 'Cover image must be 4 MB or smaller.', 'coverImage');
        }
        // Streaming size cap before parsing (QA round 2 F10).
        const multipart = await readMultipartForm(request, MAX_COVER_IMAGE_BYTES + 64 * 1024);
        if (multipart.response) return multipart.response;
        const formData = multipart.form;
        const file = formData.get('file');
        const extension = validateCoverUpload(file);
        const organizationId = await ensureDefaultOrganization();
        const filename = `${randomUUID()}${extension}`;
        const storage = getCoverImageStoragePath(organizationId, filename);
        const bytes = Buffer.from(await file.arrayBuffer());
        // The bytes must be the image type they claim (4b item 3).
        const sniffed = sniffImageType(bytes);
        const expected = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }[extension];
        if (!sniffed || sniffed !== expected) {
            return NextResponse.json({ error: { code: 'INVALID_COVER_IMAGE', message: 'ไฟล์ไม่ใช่รูป PNG, JPG หรือ WebP ที่ถูกต้อง', field: 'coverImage' } }, { status: 400 });
        }
        await mkdir(storage.organizationDir, { recursive: true });
        await writeFile(storage.target, bytes, { flag: 'wx' });
        const coverImagePath = path.relative(process.cwd(), storage.target).replace(/\\/g, '/');
        await writeAdminAudit({
            organizationId,
            actorUserId: auth.session.uid,
            action: 'UPLOAD',
            entity: 'COURSE_COVER',
            message: 'Uploaded course cover',
        });
        return NextResponse.json({ coverImagePath, coverUrl: `/api/course-covers/${String(organizationId)}/${filename}` }, { status: 201 });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

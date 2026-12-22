import { NextResponse } from 'next/server';
import { readMultipartForm } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { importAdminContext } from '@/lib/user-import/access';
import { ImportError, previewImport } from '@/lib/user-import/service';

export async function POST(request) {
    try {
        const checked = await importAdminContext(request, 'preview');
        if (checked.response) return checked.response;
        // Streaming size cap before parsing (QA round 2 F10).
        const multipart = await readMultipartForm(request, 2 * 1024 * 1024 + 64 * 1024);
        if (multipart.response) return multipart.response;
        const form = multipart.form;
        const file = form.get('file');
        if (!file || typeof file.arrayBuffer !== 'function') {
            return codedError(400, 'FILE_REQUIRED', 'กรุณาเลือกไฟล์ CSV', 'file');
        }
        return NextResponse.json(await previewImport(file, checked.session.uid));
    } catch (error) {
        if (error instanceof ImportError) return codedError(error.status, error.code, error.message, null);
        console.error('[admin/users/import/preview] failed', error);
        return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดภายในระบบ');
    }
}

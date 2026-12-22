import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId, qbError } from '@/lib/question-bank/errors';
import { importQuestions } from '@/lib/question-bank/import';
import { readMultipartForm } from '@/lib/server/request-validation';

/** POST multipart {file} ?dryRun=1 — report only; without dryRun all rows or none. */
export async function POST(request, { params }) {
    return adminRoute(request, async (ctx, _body, url) => {
        const bankId = parseId((await params).bankId, 'bankId');
        // Streaming size cap (QA round 2 F10); 1 MiB file + multipart overhead.
        const multipart = await readMultipartForm(request, 1024 * 1024 + 64 * 1024);
        if (multipart.response?.status === 413) throw qbError('FILE_TOO_LARGE', 'ไฟล์ต้องไม่เกิน 1 MB', 'file');
        if (multipart.response) throw qbError('INVALID_FILE', 'ต้องส่งไฟล์แบบ multipart/form-data', 'file');
        const form = multipart.form;
        const dryRun = ['1', 'true'].includes(String(url.searchParams.get('dryRun') || '').toLowerCase());
        return json(await importQuestions(ctx, bankId, form.get('file'), { dryRun }));
    }, { write: true, limit: 20, limitKey: 'qb-import' });
}

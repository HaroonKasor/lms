import { NextRequest } from 'next/server';
import { POST as createCourse } from '../route';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';

/** Creates a step-one course draft using the normal course endpoint implementation. */
export async function POST(request) {
    // Size-capped read (QA round 2 F10); the course endpoint applies the same 1 MiB cap.
    let body;
    try {
        body = await readJsonCapped(request, 1024 * 1024);
    } catch (error) {
        if (isBodyTooLarge(error)) return payloadTooLargeResponse();
        return Response.json({ error: { code: 'INVALID_JSON', message: 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง' } }, { status: 400 });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return Response.json({ error: { code: 'INVALID_JSON', message: 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง' } }, { status: 400 });
    }
    // A real request (same URL, cookies and headers) carrying the draft flag:
    // the course endpoint reads the raw body through the capped reader.
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    headers.set('content-type', 'application/json');
    return createCourse(new NextRequest(request.url, { method: 'POST', headers, body: JSON.stringify({ ...body, saveDraft: true }) }));
}

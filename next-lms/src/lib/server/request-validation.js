import { NextResponse } from 'next/server';

// QA round 2 F10: bodies are size-capped BEFORE parsing. JSON default 64 KB
// (routes pass `maxBytes` when they legitimately need more).
export const DEFAULT_JSON_MAX_BYTES = 64 * 1024;

function jsonError(message, status = 400) {
    return NextResponse.json({ error: message }, { status });
}

function tooLarge() {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด' } }, { status: 413 });
}

class BodyTooLargeError extends Error {
    constructor() {
        super('Body too large');
        this.code = 'PAYLOAD_TOO_LARGE';
    }
}

/**
 * Reads the request body as bytes, stopping as soon as it passes `maxBytes`
 * (the declared Content-Length is checked first; a chunked or lying body is
 * counted while streaming). Throws BodyTooLargeError.
 */
export async function readBodyBytes(request, maxBytes) {
    const declared = Number(request?.headers?.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError();
    if (!request?.body || typeof request.body.getReader !== 'function') {
        const buffer = new Uint8Array(await request.arrayBuffer());
        if (buffer.byteLength > maxBytes) throw new BodyTooLargeError();
        return buffer;
    }
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new BodyTooLargeError();
        }
        chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

export function isBodyTooLarge(error) {
    return error instanceof BodyTooLargeError || error?.code === 'PAYLOAD_TOO_LARGE';
}

/**
 * multipart/form-data with a streaming size cap. Returns { form } or
 * { response } (413 when too large, 400 when not parseable).
 */
export async function readMultipartForm(request, maxBytes) {
    let bytes;
    try {
        bytes = await readBodyBytes(request, maxBytes);
    } catch (error) {
        if (isBodyTooLarge(error)) return { form: null, response: tooLarge() };
        return { form: null, response: jsonError('Invalid multipart body', 400) };
    }
    try {
        const replay = new Request(request.url, { method: 'POST', headers: { 'content-type': request.headers.get('content-type') || '' }, body: bytes });
        return { form: await replay.formData(), response: null };
    } catch {
        return { form: null, response: jsonError('Invalid multipart body', 400) };
    }
}

/** The coded 413 every size-capped reader returns. */
export function payloadTooLargeResponse() {
    return tooLarge();
}

/**
 * Drop-in for `await request.json()` with a size cap: throws
 * BodyTooLargeError (check with isBodyTooLarge) or a SyntaxError.
 */
export async function readJsonCapped(request, maxBytes = DEFAULT_JSON_MAX_BYTES) {
    const bytes = await readBodyBytes(request, maxBytes);
    return JSON.parse(new TextDecoder('utf-8').decode(bytes));
}

export async function readJsonBody(request, options = {}) {
    const { requireObject = true, enforceJsonContentType = true, maxBytes = DEFAULT_JSON_MAX_BYTES } = options;

    const contentType = String(request?.headers?.get('content-type') || '').toLowerCase();
    if (enforceJsonContentType && !contentType.includes('application/json')) {
        return {
            data: null,
            response: jsonError('Content-Type must be application/json', 415),
        };
    }

    let body;
    try {
        const bytes = await readBodyBytes(request, maxBytes);
        body = JSON.parse(new TextDecoder('utf-8').decode(bytes));
    } catch (error) {
        if (isBodyTooLarge(error)) return { data: null, response: tooLarge() };
        return {
            data: null,
            response: jsonError('Invalid JSON body', 400),
        };
    }

    if (requireObject && (!body || Array.isArray(body) || typeof body !== 'object')) {
        return {
            data: null,
            response: jsonError('JSON body must be an object', 400),
        };
    }

    return { data: body, response: null };
}

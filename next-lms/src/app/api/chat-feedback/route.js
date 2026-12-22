import { NextResponse } from 'next/server';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';
import { requireSession } from '@/lib/server/auth';
import { createChatFeedback } from '@/lib/server/chat-feedback';

function sanitizePayload(body = {}) {
    return {
        messageId: String(body?.messageId || '').trim(),
        rating: String(body?.rating || '').trim().toLowerCase(),
        reason: String(body?.reason || '').trim(),
        assistantMessage: String(body?.assistantMessage || '').trim(),
        conversation: Array.isArray(body?.conversation) ? body.conversation : [],
        pagePath: String(body?.pagePath || '').trim(),
        intent: String(body?.intent || '').trim().toLowerCase(),
        provider: String(body?.provider || '').trim().toLowerCase(),
        intentConfidence: Number(body?.intentConfidence || 0),
    };
}

export async function POST(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;

        let rawBody;
        try {
            rawBody = await readJsonCapped(request);
        } catch (error) {
            if (isBodyTooLarge(error)) return payloadTooLargeResponse();
            return NextResponse.json({ error: { code: 'INVALID_JSON', message: 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง' } }, { status: 400 });
        }
        const payload = sanitizePayload(rawBody);
        if (!payload.rating || !payload.assistantMessage) {
            return NextResponse.json(
                { error: 'rating and assistantMessage are required' },
                { status: 400 }
            );
        }

        const created = await createChatFeedback({
            request,
            session,
            messageId: payload.messageId,
            rating: payload.rating,
            reason: payload.reason,
            assistantMessage: payload.assistantMessage,
            conversation: payload.conversation,
            pagePath: payload.pagePath,
            intent: payload.intent,
            provider: payload.provider,
            intentConfidence: payload.intentConfidence,
        });
        return NextResponse.json({
            ok: true,
            ...created,
        });
    } catch (err) {
        const message = String(err?.message || '');
        if (message === 'Invalid rating') {
            return NextResponse.json({ error: 'rating must be up or down' }, { status: 400 });
        }
        if (message === 'assistantMessage is required') {
            return NextResponse.json({ error: 'assistantMessage is required' }, { status: 400 });
        }
        console.error('[chat-feedback/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

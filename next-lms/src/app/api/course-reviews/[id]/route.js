import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

function limited(session) {
    return takeRateLimitToken({ key: `course-reviews:${session.uid}`, windowMs: 60000, maxAttempts: 20 });
}

function idOf(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function parsePatch(body) {
    const result = {};
    if (Object.prototype.hasOwnProperty.call(body || {}, 'rating')) {
        const rating = body.rating;
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) return codedError(400, 'INVALID_RATING', 'Rating must be an integer from 1 to 5.', 'rating');
        result.rating = rating;
    }
    if (Object.prototype.hasOwnProperty.call(body || {}, 'comment')) {
        if (typeof body.comment !== 'string' && body.comment !== null) return codedError(400, 'INVALID_COMMENT', 'Comment must be a string.', 'comment');
        const comment = String(body.comment ?? '').trim();
        if (comment.length > 1000) return codedError(400, 'INVALID_COMMENT', 'Comment must be 1,000 characters or fewer.', 'comment');
        result.review_text = comment || null;
    }
    return Object.keys(result).length ? result : codedError(400, 'INVALID_REVIEW', 'Rating or comment is required.');
}

export async function PATCH(request, { params }) {
    const { session, response } = await requireSession(request);
    if (response) return codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
    const rate = limited(session);
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    try {
        const id = idOf((await params).id);
        if (!id) return codedError(400, 'INVALID_ID', 'Invalid review id.', 'id');
        const existing = await prisma.course_reviews.findFirst({ where: { id, user_id: session.uid } });
        if (!existing) return codedError(404, 'NOT_FOUND', 'Review not found.');
        const { data, response: bodyResponse } = await readJsonBody(request);
        if (bodyResponse) return bodyResponse.status === 413 ? bodyResponse : codedError(400, 'INVALID_JSON', 'Invalid JSON body.');
        const dataToUpdate = parsePatch(data);
        if (dataToUpdate instanceof Response) return dataToUpdate;
        const updated = await prisma.course_reviews.update({ where: { id }, data: dataToUpdate, select: { updatedAt: true } });
        return NextResponse.json({ updatedAt: updated.updatedAt });
    } catch (error) {
        console.error('[course-reviews/PATCH] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ไม่สามารถแก้ไขรีวิวได้');
    }
}

export async function DELETE(request, { params }) {
    const { session, response } = await requireSession(request);
    if (response) return codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
    const rate = limited(session);
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    try {
        const id = idOf((await params).id);
        if (!id) return codedError(400, 'INVALID_ID', 'Invalid review id.', 'id');
        const existing = await prisma.course_reviews.findFirst({ where: { id, user_id: session.uid }, select: { id: true } });
        if (!existing) return codedError(404, 'NOT_FOUND', 'Review not found.');
        await prisma.course_reviews.delete({ where: { id } });
        return new NextResponse(null, { status: 204 });
    } catch (error) {
        console.error('[course-reviews/DELETE] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ไม่สามารถลบรีวิวได้');
    }
}

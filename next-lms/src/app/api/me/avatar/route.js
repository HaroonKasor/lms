import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { readMultipartForm } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { sniffImageType } from '@/lib/course-authoring/cover-url';

export const runtime = 'nodejs';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const EXTENSION = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
// Same storage and serving as the old /api/users/profile/avatar, so existing
// avatars keep working (served by GET /api/uploads/image?file=).
const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads', 'courses');

/**
 * POST /api/me/avatar (multipart "file") — set the caller's avatar (item 13).
 * PNG, JPEG or WebP up to 5 MB; the bytes must be the type they claim.
 * Errors are coded: AVATAR_REQUIRED, AVATAR_TYPE, AVATAR_TOO_LARGE,
 * AVATAR_CONTENT, PAYLOAD_TOO_LARGE, RATE_LIMITED.
 */
export async function POST(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const rate = takeRateLimitToken({ key: `avatar:${session.uid}`, windowMs: 10 * 60_000, maxAttempts: 10 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'อัปโหลดบ่อยเกินไป กรุณารอสักครู่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    if (!String(request.headers.get('content-type') || '').toLowerCase().startsWith('multipart/form-data')) {
        return codedError(400, 'AVATAR_REQUIRED', 'กรุณาเลือกรูปโปรไฟล์', 'file');
    }
    const multipart = await readMultipartForm(request, MAX_FILE_SIZE + 64 * 1024);
    if (multipart.response) return multipart.response;
    const file = multipart.form.get('file');
    if (!file || typeof file === 'string') return codedError(400, 'AVATAR_REQUIRED', 'กรุณาเลือกรูปโปรไฟล์', 'file');
    const extension = EXTENSION[String(file.type || '').toLowerCase()];
    if (!extension) return codedError(400, 'AVATAR_TYPE', 'รองรับเฉพาะรูป PNG, JPG หรือ WebP', 'file');
    if (file.size > MAX_FILE_SIZE) return codedError(413, 'AVATAR_TOO_LARGE', 'รูปต้องมีขนาดไม่เกิน 5 MB', 'file');
    const bytes = Buffer.from(await file.arrayBuffer());
    if (sniffImageType(bytes) !== String(file.type).toLowerCase()) return codedError(400, 'AVATAR_CONTENT', 'ไฟล์ไม่ใช่รูปภาพตามชนิดที่ระบุ', 'file');
    const fileName = `avatar-${session.uid}-${Date.now()}-${crypto.randomUUID()}${extension}`;
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.writeFile(path.join(UPLOAD_DIR, fileName), bytes, { flag: 'wx' });
    const avatarUrl = `/api/uploads/image?file=${encodeURIComponent(fileName)}`;
    await prisma.userProfile.upsert({ where: { userId: Number(session.uid) }, update: { avatarUrl }, create: { userId: Number(session.uid), avatarUrl } });
    return NextResponse.json({ avatarUrl }, { status: 201 });
}

/** DELETE /api/me/avatar — remove the caller's avatar. */
export async function DELETE(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    await prisma.userProfile.updateMany({ where: { userId: Number(session.uid) }, data: { avatarUrl: null } });
    return NextResponse.json({ avatarUrl: null });
}

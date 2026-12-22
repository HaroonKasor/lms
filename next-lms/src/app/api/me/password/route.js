import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword, verifyPassword } from '@/lib/password';
import { validateRegisterInput } from '@/lib/validation/register';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { reissueSessionCookie } from '@/lib/server/account';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { sendPasswordChangedEmail } from '@/lib/server/mailer';

export async function POST(request) {
    const { session, response } = await requireSession(request); if (response) return response;
    const rate = takeRateLimitToken({ key: `password:${session.uid}`, windowMs: 10 * 60_000, maxAttempts: 5 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'เปลี่ยนรหัสผ่านบ่อยเกินไป กรุณาลองใหม่ภายหลัง', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const parsed = await readJsonBody(request); const body = parsed.data;
    if (parsed.response?.status === 413) return parsed.response;
    // Only the two password fields; anything else (e.g. role) is rejected (QA round 2 F17).
    if (body && Object.keys(body).some((key) => key !== 'currentPassword' && key !== 'newPassword')) return codedError(400, 'UNKNOWN_FIELD', 'ส่งข้อมูลที่ไม่รองรับมาด้วย');
    if (parsed.response || !body || typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') return codedError(400, 'INVALID_PASSWORD', 'ข้อมูลรหัสผ่านไม่ถูกต้อง');
    const user = await prisma.user.findUnique({ where: { id: session.uid }, select: { id: true, passwordHash: true, tokenVersion: true, email: true, username: true } });
    if (!user?.passwordHash) return codedError(400, 'NO_PASSWORD_SET', 'บัญชีนี้ยังไม่มีรหัสผ่าน โปรดกู้คืนผ่านบัญชี Google');
    if (!await verifyPassword(body.currentPassword, user.passwordHash)) return codedError(400, 'WRONG_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 'currentPassword');
    // The current password was just verified, so equality means no change (QA round 5 R5-8).
    if (body.newPassword === body.currentPassword) return codedError(400, 'PASSWORD_UNCHANGED', 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน', 'newPassword');
    const policy = validateRegisterInput({ username: 'account', email: 'account@example.test', password: body.newPassword, fullName: '', phone: '' });
    if (!policy.valid) return codedError(400, 'INVALID_PASSWORD', policy.message || policy.error, 'newPassword');
    const updated = await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(body.newPassword), passwordSetAt: new Date(), mustChangePassword: false, tokenVersion: { increment: 1 } }, select: { tokenVersion: true } });
    const result = NextResponse.json({ ok: true });
    await reissueSessionCookie(result, request, { uid: session.uid, role: session.role, tokenVersion: updated.tokenVersion, mustChangePassword: false });
    sendPasswordChangedEmail({ to: user.email, name: user.username }).catch(() => {});
    return result;
}

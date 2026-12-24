import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
import { consumePasswordResetToken, cleanupPasswordResetTokens } from '@/lib/server/password-reset';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { checkPasswordPolicy } from '@/lib/validation/register';
import { clearLoginFailures, clearLoginRateLimitKeys, loginAccountKey } from '@/lib/server/login-backoff';

const BAD_LINK_MESSAGE = 'ลิงก์ตั้งรหัสผ่านใหม่ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่';
const MAX_TOKEN_LENGTH = 256;

/**
 * POST /api/auth/reset-password { token, password, confirmPassword? }.
 * The password follows the register policy (lib/validation/register.js) and
 * is checked BEFORE the one-time token is consumed, so a rejected password
 * does not burn the emailed link.
 */
export async function POST(request) {
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse.status === 413 ? invalidBodyResponse : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');

        const token = typeof body?.token === 'string' ? body.token.trim() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        const confirmPassword = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

        if (!token || token.length > MAX_TOKEN_LENGTH) {
            return codedError(400, 'INVALID_RESET_TOKEN', BAD_LINK_MESSAGE, 'token');
        }
        const policy = checkPasswordPolicy(password, 'password');
        if (policy) return codedError(400, policy.code, policy.message, policy.field);
        if (confirmPassword && password !== confirmPassword) {
            return codedError(400, 'PASSWORD_MISMATCH', 'รหัสผ่านทั้งสองช่องไม่ตรงกัน', 'confirmPassword');
        }

        const consumed = await consumePasswordResetToken(token);
        if (!consumed?.userId) return codedError(400, 'INVALID_RESET_TOKEN', BAD_LINK_MESSAGE, 'token');

        const user = await prisma.user.findUnique({
            where: { id: consumed.userId },
            select: { id: true, status: true, deletedAt: true },
        });
        if (!user || user.status !== 'active' || user.deletedAt) {
            return codedError(400, 'INVALID_RESET_TOKEN', BAD_LINK_MESSAGE, 'token');
        }

        const passwordHash = await hashPassword(password);
        await prisma.user.update({
            where: { id: user.id },
            data: { passwordHash, passwordSetAt: new Date(), tokenVersion: { increment: 1 } },
        });

        const accountKey = loginAccountKey('', user.id);
        clearLoginFailures(accountKey);
        clearLoginRateLimitKeys(accountKey);
        try {
            await cleanupPasswordResetTokens(user.id);
        } catch (err) {
            console.error('[auth/reset-password] cleanup failed', { name: err?.name, code: err?.code });
        }

        return NextResponse.json({
            success: true,
            message: 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว',
        });
    } catch (err) {
        console.error('[auth/reset-password] failed', { name: err?.name, code: err?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

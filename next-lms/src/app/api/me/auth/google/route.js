import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { AUTH_PROVIDER_GOOGLE, getUserAuthProviderMapByUserIds, removeUserAuthIdentity } from '@/lib/server/user-auth-identities';

/**
 * DELETE /api/me/auth/google — unlink the caller's Google sign-in (item 13).
 * Refused while Google is the only way in (no password set): 409
 * PASSWORD_REQUIRED, so a learner cannot lock themselves out.
 */
export async function DELETE(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const rate = takeRateLimitToken({ key: `unlink-google:${session.uid}`, windowMs: 10 * 60_000, maxAttempts: 5 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ลองบ่อยเกินไป กรุณารอสักครู่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const user = await prisma.user.findUnique({ where: { id: session.uid }, select: { id: true, passwordHash: true } });
    if (!user) return codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
    const providers = (await getUserAuthProviderMapByUserIds([session.uid])).get(Number(session.uid)) || [];
    if (!providers.includes(AUTH_PROVIDER_GOOGLE)) return codedError(404, 'NOT_LINKED', 'บัญชีนี้ไม่ได้เชื่อมกับ Google');
    if (!user.passwordHash) return codedError(409, 'PASSWORD_REQUIRED', 'ตั้งรหัสผ่านก่อนยกเลิกการเชื่อมกับ Google');
    await removeUserAuthIdentity({ userId: session.uid, provider: AUTH_PROVIDER_GOOGLE });
    await writeAdminAudit({
        organizationId: await ensureDefaultOrganization(),
        actorUserId: session.uid,
        action: 'UNLINK',
        entity: 'USER_AUTH_IDENTITY',
        entityId: Number(session.uid),
        message: 'User unlinked Google sign-in',
        details: { provider: AUTH_PROVIDER_GOOGLE },
    }).catch(() => console.error('[me/auth/google] audit write failed'));
    return NextResponse.json({ ok: true, authMethods: { password: true, google: false } });
}

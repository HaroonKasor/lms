import { codedError } from '@/lib/server/api-errors';
import { requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

export async function importAdminContext(request, kind) {
    const checked = await requireSession(request, { requireAdmin: true });
    if (checked.response) return checked;
    if (String(checked.session?.role || '').toLowerCase() !== 'admin') {
        return { session: null, response: codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์ใช้งานรายการนี้') };
    }
    const rate = takeRateLimitToken({
        key: `user-import:${kind}:${checked.session.uid}`,
        windowMs: 10 * 60 * 1000,
        maxAttempts: kind === 'preview' ? 10 : 5,
    });
    if (!rate.allowed) {
        return {
            session: null,
            response: codedError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง', null, {
                'Retry-After': String(rate.retryAfterSeconds),
            }),
        };
    }
    return checked;
}

export async function importAdminOnlyContext(request) {
    const checked = await requireSession(request, { requireAdmin: true });
    if (checked.response) return checked;
    if (String(checked.session?.role || '').toLowerCase() !== 'admin') {
        return { session: null, response: codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์ใช้งานรายการนี้') };
    }
    return checked;
}

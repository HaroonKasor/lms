import { NextResponse } from 'next/server';

/** Coded JSON error for RBAC routes: { error: { code, message, ...details } }, Thai messages. */
export function rbacJsonError(error) {
    const known = typeof error?.code === 'string' && Number(error?.status) >= 400 && Number(error?.status) < 500;
    if (!known) console.error('[rbac] failed', { name: error?.name, code: error?.code });
    return NextResponse.json(
        { error: known ? { code: error.code, message: error.message, ...(error.details || {}) } : { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' } },
        { status: known ? Number(error.status) : 500 },
    );
}

/** A positive integer path id, or null. */
export const pathId = (value) => (/^\d{1,15}$/.test(String(value)) && Number(value) > 0 ? Number(value) : null);

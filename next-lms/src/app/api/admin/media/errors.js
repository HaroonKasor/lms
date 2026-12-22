import { NextResponse } from 'next/server';

const GENERIC_MESSAGE = 'เกิดข้อผิดพลาดภายในระบบ';

export function adminMediaError(error) {
    const code = String(error?.code || '');
    if (code === 'P2002') return NextResponse.json({ error: { code: 'CONFLICT', message: 'รายการนี้มีอยู่แล้ว' } }, { status: 409 });
    if (code === 'P2025') return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'ไม่พบรายการ' } }, { status: 404 });
    if (error?.status && error?.code) {
        return NextResponse.json({ error: { code: error.code, message: error.message || GENERIC_MESSAGE, ...(error.details || {}) } }, { status: Number(error.status) });
    }
    console.error('[admin/media] internal error', { name: error?.name, code });
    return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: GENERIC_MESSAGE } }, { status: 500 });
}

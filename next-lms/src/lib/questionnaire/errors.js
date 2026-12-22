import { NextResponse } from 'next/server';

const MESSAGES = {
    UNAUTHORIZED: 'ต้องเข้าสู่ระบบก่อนใช้งาน',
    FORBIDDEN: 'ไม่มีสิทธิ์ใช้งานรายการนี้',
    NOT_FOUND: 'ไม่พบแบบสอบถามที่ระบุ',
    COURSE_NOT_FOUND: 'ไม่พบหลักสูตรที่ระบุ',
    NOT_ELIGIBLE: 'ต้องเรียนหลักสูตรให้จบก่อนตอบแบบสอบถาม',
    ALREADY_ANSWERED: 'คุณเคยตอบแบบสอบถามนี้แล้ว',
    ITEM_HAS_ANSWERS: 'ไม่สามารถเปลี่ยนรายการที่มีคำตอบแล้ว',
    RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง',
    INTERNAL_ERROR: 'เกิดข้อผิดพลาดภายในระบบ',
};

export function questionnaireError(status, code, field, extra = {}) {
    const error = { code, message: MESSAGES[code] || 'ข้อมูลไม่ถูกต้อง' };
    if (field) error.field = field;
    return NextResponse.json({ error, ...extra }, {
        status,
        headers: status === 429 && extra.retryAfter ? { 'Retry-After': String(extra.retryAfter) } : undefined,
    });
}

export function questionnaireException(code, message, field) {
    const error = new Error(message || MESSAGES[code] || 'ข้อมูลไม่ถูกต้อง');
    error.code = code;
    error.field = field;
    return error;
}

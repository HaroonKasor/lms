import { NextResponse } from 'next/server';
import { codedError } from '@/lib/server/api-errors';

const GENERIC_MESSAGE = 'เกิดข้อผิดพลาดภายในระบบ';
const CLIENT_MESSAGES = {
    INVALID_ID: 'รหัสรายการไม่ถูกต้อง',
    INVALID_JSON: 'ข้อมูล JSON ไม่ถูกต้อง',
    INVALID_DATE: 'วันที่ไม่ถูกต้อง',
    INVALID_PAGE: 'เลขหน้าไม่ถูกต้อง',
    INVALID_CATEGORY_ID: 'รหัสหมวดหมู่สื่อไม่ถูกต้อง',
    INVALID_TYPE: 'ประเภทสื่อไม่ถูกต้อง',
    INVALID_STATUS: 'สถานะสื่อไม่ถูกต้อง',
    INVALID_QUERY: 'คำค้นหาไม่ถูกต้อง',
    INVALID_NAME: 'ชื่อต้องมี 1–60 ตัวอักษร',
    INVALID_TITLE: 'ชื่อต้องมี 1–120 ตัวอักษร',
    INVALID_DESCRIPTION: 'รายละเอียดต้องเป็นข้อความ',
    INVALID_DURATION: 'ระยะเวลาสื่อไม่ถูกต้อง',
    INVALID_COVER_IMAGE: 'รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น',
    INVALID_TAGS: 'แท็กต้องเป็นรายการข้อความ',
    INVALID_YOUTUBE_ID: 'รหัสหรือลิงก์ YouTube ไม่ถูกต้อง',
    INVALID_ORDER: 'ลำดับหมวดหมู่ไม่ถูกต้อง',
    INVALID_ITEMS: 'รายการสื่อไม่ถูกต้องหรือซ้ำกัน',
    INVALID_COMPLETION: 'เงื่อนไขการเรียนจบไม่ถูกต้อง',
    INVALID_SEEK_POLICY: 'นโยบายการเลื่อนวิดีโอไม่ถูกต้อง',
    INVALID_SEGMENTS: 'ช่วงเวลาและข้อความถอดเสียงไม่ถูกต้อง',
    INVALID_UPLOAD: 'ข้อมูลอัปโหลดไม่ถูกต้อง',
    INVALID_MP4: 'ไฟล์วิดีโอ MP4 ไม่ถูกต้อง',
    UPLOAD_TOO_LARGE: 'ไฟล์อัปโหลดมีขนาดเกินกำหนด',
    PAYLOAD_TOO_LARGE: 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด',
    CATEGORY_NOT_FOUND: 'ไม่พบหมวดหมู่สื่อ',
    NOT_FOUND: 'ไม่พบรายการ',
    FORBIDDEN: 'คุณไม่มีสิทธิ์จัดการรายการนี้',
    ITEM_FORBIDDEN: 'คุณเพิ่มได้เฉพาะสื่อที่คุณสร้างเอง',
    CATEGORY_NOT_EMPTY: 'หมวดหมู่นี้ยังมีสื่ออยู่',
    MEDIA_IN_USE: 'สื่อนี้ยังมีการใช้งานในหลักสูตรสื่อ',
    MEDIA_COURSE_BOUND: 'หลักสูตรสื่อนี้ถูกผูกกับหลักสูตรเรียนแล้ว',
    RETRY_NOT_ALLOWED: 'ไม่สามารถลองถอดข้อความใหม่ได้',
};

// These conflict details are used in the media UI. Other exception details may
// contain provider or database internals and must stay on the server.
const DETAIL_FIELDS = { MEDIA_IN_USE: 'courses', MEDIA_COURSE_BOUND: 'courseIds', ITEM_FORBIDDEN: 'mediaItemIds' };

export function adminMediaError(error) {
    const code = String(error?.code || '');
    if (code === 'P2002') return codedError(409, 'CONFLICT', 'รายการนี้มีอยู่แล้ว');
    if (code === 'P2003') return codedError(409, 'CONFLICT', 'รายการอ้างอิงไม่ถูกต้องหรือยังมีการใช้งานอยู่');
    if (code === 'P2025') return codedError(404, 'NOT_FOUND', 'ไม่พบรายการ');
    const status = Number(error?.status);
    if (Object.hasOwn(CLIENT_MESSAGES, code) && status >= 400 && status < 500) {
        const message = CLIENT_MESSAGES[code];
        const detailField = DETAIL_FIELDS[code];
        if (detailField && Array.isArray(error?.details?.[detailField])) {
            return NextResponse.json({ error: { code, message, [detailField]: error.details[detailField] } }, { status });
        }
        return codedError(code === 'UPLOAD_TOO_LARGE' ? 413 : status, code, message);
    }
    console.error('[admin/media] internal error', { name: error?.name, code });
    return codedError(500, 'INTERNAL_ERROR', GENERIC_MESSAGE);
}

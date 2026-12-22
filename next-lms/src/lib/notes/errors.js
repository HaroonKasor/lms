import { codedError } from '@/lib/server/api-errors';

export const NOTE_MESSAGES = {
    UNAUTHORIZED: 'ต้องเข้าสู่ระบบก่อนใช้งาน',
    FORBIDDEN: 'ไม่มีสิทธิ์ใช้งานโน้ต',
    NOT_FOUND: 'ไม่พบโน้ตที่ระบุ',
    NOT_ENROLLED: 'คุณยังไม่ได้ลงทะเบียนหลักสูตรนี้',
    INVALID_JSON: 'รูปแบบ JSON ไม่ถูกต้อง',
    INVALID_ID: 'รหัสต้องเป็นจำนวนเต็มบวก',
    INVALID_BODY: 'ข้อความต้องมีความยาว 1 ถึง 5,000 ตัวอักษร',
    INVALID_POSITION: 'ตำแหน่งวิดีโอต้องเป็นจำนวนเต็ม 0 ถึง 86,400 หรือ null',
    INVALID_SECTION: 'บทเรียนนี้ไม่อยู่ในหลักสูตรที่ระบุ',
    INVALID_MEDIA_ITEM: 'สื่อนี้ไม่อยู่ในหลักสูตรที่ระบุ',
    INVALID_QUERY: 'คำค้นหาต้องมีความยาว 2 ถึง 100 ตัวอักษร',
    INVALID_PAGINATION: 'หน้าหรือขนาดหน้าต้องไม่ถูกต้อง',
    INVALID_UPDATE: 'ต้องระบุ body หรือ positionSeconds อย่างน้อยหนึ่งรายการ',
    RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง',
    INTERNAL_ERROR: 'เกิดข้อผิดพลาดภายในระบบ',
};

export function noteError(status, code, field = null, headers = {}) {
    return codedError(status, code, NOTE_MESSAGES[code] || NOTE_MESSAGES.INTERNAL_ERROR, field, headers);
}

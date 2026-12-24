/** @jest-environment node */
const fs = require('node:fs');
const path = require('node:path');

const appRoot = path.resolve(__dirname, '../..');
const document = fs.readFileSync(path.join(__dirname, 'api-errors.md'), 'utf8');
const requiredCodes = [
    'METHOD_NOT_ALLOWED',
    'CROSS_SITE_REQUEST',
    'INVALID_COVER_IMAGE',
    'RATE_LIMITED',
    'LOGIN_BACKOFF',
    'REVIEW_SCAN_LIMIT',
    'CONFLICT',
    'INVALID_ASSESSMENT_FIELDS',
    'ASSESSMENT_NOT_FOUND',
    'ASSESSMENT_IN_USE',
    'MEDIA_COURSE_BOUND',
    'INVALID_COMPLETION',
    'INVALID_MULTIPART',
    'SERVICE_UNAVAILABLE',
    'SECTION_REBIND_HAS_PROGRESS',
    'ASSESSMENT_ARCHIVED',
    // Login forwards the 413 response from readJsonBody.
    'PAYLOAD_TOO_LARGE',
];

const routeCodes = ['login', 'logout'].flatMap((route) => {
    const source = fs.readFileSync(path.join(appRoot, 'src/app/api/auth', route, 'route.js'), 'utf8');
    return [...source.matchAll(/\bcodedError\(\s*[^,]+,\s*['"]([A-Z][A-Z0-9_]*)['"]/g)].map((match) => match[1]);
});

test.each([...new Set([...requiredCodes, ...routeCodes])])('API error contract documents %s', (code) => {
    expect(document).toMatch(new RegExp('\\b' + code + '\\b'));
});

test.each([
    [503, 'SERVICE_UNAVAILABLE', 'ไม่สามารถตรวจสอบสิทธิ์ได้ในขณะนี้'],
    [503, 'SERVICE_UNAVAILABLE', 'ระบบไม่พร้อมให้บริการชั่วคราว กรุณาลองใหม่อีกครั้ง'],
    [409, 'PROGRESS_BUSY', 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่'],
    [400, 'INVALID_REPORT_QUERY', 'ตัวกรองรายงานไม่ถูกต้อง'],
    [404, 'REPORT_NOT_FOUND', 'ไม่พบรายงาน'],
    [409, 'SECTION_REBIND_HAS_PROGRESS', 'ไม่สามารถเปลี่ยนเนื้อหาของบทเรียนที่มีความคืบหน้าการเรียนแล้ว'],
    [409, 'ASSESSMENT_ARCHIVED', 'ไม่สามารถเผยแพร่แบบประเมินที่เก็บถาวรแล้ว'],
    [503, 'REVIEW_SCAN_LIMIT', 'รีวิวมีจำนวนมากเกินไป กรุณากรองตามหลักสูตรหรือคะแนน'],
    [409, 'CONFLICT', 'รายการนี้มีอยู่แล้ว'],
    [409, 'CONFLICT', 'รายการอ้างอิงไม่ถูกต้องหรือยังมีการใช้งานอยู่'],
    [400, 'INVALID_ASSESSMENT_FIELDS', 'ข้อมูลแบบประเมินไม่ถูกต้อง'],
    [404, 'ASSESSMENT_NOT_FOUND', 'ไม่พบแบบประเมิน'],
    [409, 'ASSESSMENT_IN_USE', 'ลบได้เฉพาะแบบประเมินฉบับร่างที่ยังไม่มีผลการประเมิน'],
    [409, 'MEDIA_COURSE_BOUND', 'หลักสูตรสื่อนี้ถูกผูกกับหลักสูตรเรียนแล้ว'],
    [400, 'INVALID_COMPLETION', 'เงื่อนไขการเรียนจบไม่ถูกต้อง'],
    [400, 'INVALID_MULTIPART', 'ส่วนหัวอัปโหลดมีขนาดใหญ่เกินกำหนด'],
])('documents status %i and the Thai message for %s', (status, code, message) => {
    const prefix = '| ' + status + ' | `'+ code + '` |';
    expect(document.split('\n').some((line) => line.startsWith(prefix) && line.includes(message))).toBe(true);
});

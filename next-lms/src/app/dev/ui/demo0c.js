// Sample copy and fake data for the 0c part of the /dev/ui gallery only.

export const copy0c = {
    cards: 'การ์ด',
    apiRow: 'จาก /api/catalog/courses (ข้อมูลจริงในฐานข้อมูล)',
    states: 'สถานะของการ์ดคอร์ส',
    continueTitle: 'เรียนต่อ (การ์ดหลักของแดชบอร์ด)',
    paths: 'เส้นทางการเรียนรู้',
    certificates: 'ใบประกาศ',
    apiError: 'โหลดคอร์สจาก API ไม่สำเร็จ',
    apiEmpty: 'ยังไม่มีคอร์สสาธารณะในฐานข้อมูล',

    widgets: 'องค์ประกอบอื่น',
    stars: 'ดาว',
    starsInput: 'ให้คะแนนคอร์สนี้',
    starsInputError: 'เลือกคะแนนก่อนส่งรีวิว',
    progress: 'ความคืบหน้า',
    progressLabel: 'ความคืบหน้าของคอร์ส',
    stepper: 'ขั้นตอนสร้างคอร์ส',
    stepperClicked: (label) => `ไปที่ขั้น ${label}`,
    dropzone: 'อัปโหลดไฟล์',
    dropLabel: 'ไฟล์ TinCan',
    dropLimit: 'ZIP · สูงสุด 200 MB',
    dropCover: 'รูปปกคอร์ส',
    dropCoverLimit: 'PNG, JPG, WEBP · สูงสุด 4 MB',
    dropServerError: 'ไม่พบ tincan.xml ที่ชั้นนอกสุดของไฟล์ zip',
    simulate: 'จำลองการอัปโหลด',
    qr: 'คิวอาร์โค้ด',
    qrValue: 'https://goskillup.example/verify/GSU-69-04821',
    qrLabel: 'คิวอาร์โค้ดสำหรับตรวจสอบใบประกาศ GSU-69-04821',
    richText: 'ข้อความจัดรูปแบบ',
    renderer: 'แสดงผล (ข้อความจากเซิร์ฟเวอร์)',
    editor: 'คำอธิบายคอร์ส',
    dateRange: 'ช่วงวันที่ของรายงาน',
    avatar: 'รูปโปรไฟล์และเส้นทางหน้า',
    names: ['ศิริวรรณ ดวงดี', 'ประภาส เกียรติกุล', 'Somchai Jaidee'],
};

export const steps = [
    { id: 'basic', label: 'ข้อมูลพื้นฐาน', status: 'done' },
    { id: 'detail', label: 'รายละเอียดคอร์ส', status: 'current' },
    { id: 'publish', label: 'ตรวจและเผยแพร่', status: 'upcoming' },
];

export const stepsError = [
    { id: 'basic', label: 'ข้อมูลพื้นฐาน', status: 'error' },
    { id: 'detail', label: 'รายละเอียดคอร์ส', status: 'upcoming' },
];

// Server-provided Markdown, including hostile input the renderer must show as text.
export const sampleMarkdown = `## วิธีรับใบประกาศ

เมื่อเรียนครบทุกคลิปและ**ผ่านแบบทดสอบ** ระบบจะออกใบประกาศให้ภายใน 1 วัน
ดูรายละเอียดเพิ่มที่ [ศูนย์ช่วยเหลือ](/help/certificates) หรือ [เว็บไซต์](https://example.com)

- ใบประกาศมี*รหัสตรวจสอบ*เฉพาะ
- สแกนคิวอาร์โค้ดเพื่อตรวจสอบ

1. เปิดหน้าใบประกาศ
2. กด \`ดาวน์โหลด PDF\`

> ทดสอบความปลอดภัย: <script>alert('x')</script> และ [ลิงก์ร้าย](javascript:alert(1)) ต้องแสดงเป็นข้อความ`;

export const sampleEditor = 'คอร์สนี้สอน **สูตรพื้นฐาน** ที่ใช้บ่อยในงานประจำวัน\n\n- SUM และ AVERAGE\n- IF ซ้อนกัน';

export const fallbackCourses = [
    { id: 101, title: 'Excel พื้นฐานสำหรับงานประจำวัน', category: { name: 'ทักษะดิจิทัล' }, level: 'beginner', free: false, coverUrl: null, estimatedMinutes: 108, enrollmentCount: 940, lessonCount: 12 },
];

export const sampleStates = (course) => [
    { key: 'open', label: 'ยังไม่ลงทะเบียน (มีคะแนน)', props: { course: { ...course, lessonCount: course.lessonCount || 7, rating: 4.4, ratingCount: 57 } } },
    { key: 'enrolled', label: 'กำลังเรียน', props: { course, status: 'enrolled', progress: { percent: 42, done: 4, total: 9 } } },
    { key: 'pending', label: 'รออนุมัติ', props: { course, status: 'pending' } },
    { key: 'completed', label: 'เรียนจบแล้ว', props: { course, status: 'completed' } },
    { key: 'nocover', label: 'ไม่มีรูปปก / ปกเสีย', props: { course: { ...course, coverUrl: '/missing-cover.webp', title: 'ชื่อคอร์สที่ยาวมากจนต้องตัดเหลือสองบรรทัดเพื่อให้การ์ดสูงเท่ากันทุกใบในแถว' } } },
];

export const samplePaths = [
    { id: 1, title: 'พนักงานออฟฟิศยุคดิจิทัล', summary: 'สำหรับคนทำงานออฟฟิศที่ใช้ Excel และเอกสารทุกวัน', category: { name: 'ทักษะดิจิทัล' }, courseCount: 4, estimatedMinutes: 358, level: 'beginner' },
    { id: 2, title: 'ความปลอดภัยในที่ทำงาน', summary: 'สำหรับพนักงานใหม่และหัวหน้างาน', category: { name: 'ความปลอดภัย' }, courseCount: 3, estimatedMinutes: 200, level: 'beginner', completedCount: 1 },
    { id: 3, title: 'วิเคราะห์ข้อมูลด้วย Excel', summary: 'สำหรับคนที่ต้องทำรายงานตัวเลข', category: { name: 'ทักษะดิจิทัล' }, courseCount: 4, estimatedMinutes: 370, level: 'intermediate', completedCount: 4 },
];

export const sampleCertificates = [
    {
        code: 'GSU-69-04821',
        title: 'Excel พื้นฐานสำหรับงานประจำวัน',
        recipientName: 'นภัสสร มีสุข',
        issuedAt: '2026-10-14',
        viewHref: '/certificates',
        pdfHref: '/certificates',
        verifyUrl: 'https://goskillup.example/verify/GSU-69-04821',
    },
    {
        code: 'GSU-69-03917',
        title: 'อพยพหนีไฟและใช้ถังดับเพลิง',
        recipientName: 'นภัสสร มีสุข',
        issuedAt: '2026-09-28',
        viewHref: '/certificates',
        pdfHref: '/certificates',
        verifyUrl: 'https://goskillup.example/verify/GSU-69-03917',
    },
];

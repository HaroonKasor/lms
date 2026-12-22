// Sample copy and fake rows for the /dev/ui gallery only (never shipped to a real page).

export const copy0b = {
    overlays: 'หน้าต่างและการแจ้งเตือน',
    tableTitle: 'ตารางข้อมูล',
    feedback: 'สถานะของรายการ',
    pagination: 'เลขหน้า',
    menuTooltip: 'เมนูและคำแนะนำ',

    cancel: 'ยกเลิก',
    openModal: 'เปลี่ยนหมวดหมู่',
    modalTitle: 'เปลี่ยนหมวดหมู่ 2 คอร์ส',
    modalField: 'หมวดหมู่ใหม่',
    modalSave: 'เปลี่ยนหมวดหมู่ 2 คอร์ส',
    modalDone: 'เปลี่ยนหมวดหมู่แล้ว',

    openConfirm: 'ย้ายผู้เรียน',
    confirmTitle: 'ย้าย 12 ผู้เรียนไปรอบใหม่',
    confirmLabel: 'ย้าย 12 ผู้เรียน',
    confirmDone: 'ย้ายผู้เรียนแล้ว',
    confirmDetails: [
        { label: 'คอร์ส', value: 'ความปลอดภัยในที่ทำงาน' },
        { label: 'จากรอบ', value: 'รอบ 1/2569' },
        { label: 'ไปรอบ', value: 'รอบ 2/2569' },
    ],

    openDanger: 'ลบคอร์ส',
    dangerTitle: 'ลบ 2 คอร์ส',
    dangerLabel: 'ลบ 2 คอร์ส',
    dangerDone: 'ลบแล้ว 2 คอร์ส',
    dangerDetails: [
        { label: 'คอร์ส', value: 'SAF-001, PDP-014' },
        { label: 'ผู้เรียนที่ได้รับผล', value: '165 คน' },
    ],
    dangerWarning: 'ผู้เรียนจะเข้าเรียนคอร์สนี้ไม่ได้อีก และย้อนกลับไม่ได้',

    openTyped: 'ลบถาวรจากถังขยะ',
    typedTitle: 'ลบถาวร 3 ผู้ใช้',
    typedLabel: 'ลบถาวร 3 ผู้ใช้',
    typedWord: 'ลบถาวร',
    typedDone: 'ลบถาวรแล้ว 3 ผู้ใช้',
    typedDetails: [{ label: 'ผู้ใช้', value: 'สมชาย ใจดี, วรรณา ศรีสุข, ปกรณ์ แก้วมณี' }],
    typedWarning: 'ข้อมูลการเรียนและใบประกาศของผู้ใช้ทั้งหมดจะหายไป กู้คืนไม่ได้',

    openDrawer: 'ดูรายละเอียดผู้เรียน',
    drawerTitle: 'สมชาย ใจดี',
    drawerClose: 'ปิด',
    drawerSave: 'บันทึก',
    drawerRows: [
        { label: 'อีเมล', value: 'somchai@example.com' },
        { label: 'กลุ่ม', value: 'ฝ่ายคลังสินค้า' },
        { label: 'คอร์สที่ลงทะเบียน', value: '4 คอร์ส' },
        { label: 'เรียนจบ', value: '3 คอร์ส' },
    ],

    toastSuccess: 'แจ้งสำเร็จ',
    toastError: 'แจ้งข้อผิดพลาด',
    toastInfo: 'แจ้งพร้อมเลิกทำ',
    toastSuccessText: 'เผยแพร่แล้ว',
    toastErrorText: 'ผู้เรียนไม่ได้อยู่ในกลุ่มที่กำหนด',
    toastInfoText: 'ย้ายไปถังขยะแล้ว',
    toastUndo: 'เลิกทำ',
    toastUndone: 'กู้คืนแล้ว',

    exportMenu: 'ส่งออก',
    exportCsv: 'ส่งออกเป็น CSV',
    exportXlsx: 'ส่งออกเป็น Excel',
    exportDone: 'กำลังเตรียมไฟล์',
    tooltipDownload: 'ดาวน์โหลดรายงานทั้งหมดที่กรองไว้',
    download: 'ดาวน์โหลด',
    tooltipRefresh: 'โหลดข้อมูลล่าสุด',
    refresh: 'โหลดใหม่',

    emptyTitle: 'ยังไม่มีคอร์ส',
    addCourse: 'เพิ่มคอร์ส',
    noResults: (q) => `ไม่พบผลที่ตรงกับ “${q}”`,
    clearFilters: 'ล้างตัวกรอง',
    errorMessage: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่',
    skeleton: 'โครงร่างระหว่างโหลด',

    search: 'ค้นหาคอร์ส',
    stateLabel: 'สถานะตัวอย่าง',
    states: { ready: 'มีข้อมูล', loading: 'กำลังโหลด', empty: 'ว่าง', error: 'ผิดพลาด' },
    unit: 'คอร์ส',
    columns: { code: 'รหัส', name: 'ชื่อคอร์ส', type: 'ประเภท', status: 'สถานะ', learners: 'ผู้เรียน', updated: 'แก้ไขล่าสุด' },
    bulkPublish: 'เผยแพร่',
    bulkArchive: 'เก็บถาวร',
    bulkDelete: 'ลบ',
    published: (n) => `เผยแพร่แล้ว ${n} คอร์ส`,
    archived: (n) => `เก็บถาวรแล้ว ${n} คอร์ส`,
    deleteTitle: (n) => `ลบ ${n} คอร์ส`,
    deleteLabel: (n) => `ลบ ${n} คอร์ส`,
    deleteDone: (n) => `ลบแล้ว ${n} คอร์ส`,
    deleteWarning: 'ผู้เรียนจะเข้าเรียนคอร์สเหล่านี้ไม่ได้อีก และย้อนกลับไม่ได้',
    detailsCourses: 'คอร์ส',
    detailsLearners: 'ผู้เรียนที่ได้รับผล',
    learnersCount: (n) => `${n.toLocaleString('th-TH')} คน`,
    menuEdit: 'แก้ไขคอร์ส',
    menuView: 'ดูหน้าคอร์ส',
    menuArchive: 'เก็บถาวร',
    menuArchiveReason: 'มีผู้เรียนกำลังเรียนอยู่',
    menuDelete: 'ลบคอร์ส',
    opened: (name) => `เปิด ${name}`,
    tableLabel: 'รายการคอร์ส',
};

const NAMES = [
    'ความปลอดภัยในที่ทำงาน',
    'กฎหมาย PDPA เบื้องต้น',
    'การดับเพลิงขั้นต้น',
    'การยกของหนักอย่างถูกวิธี',
    'การรับเรื่องร้องเรียนลูกค้า',
    'การใช้ Excel สำหรับงานบัญชี',
    'การเขียนแผนธุรกิจ',
    'การล้างมือที่ถูกต้อง',
    'การเบิกพัสดุผ่านระบบ',
    'การโทรติดตามลูกค้า',
    'สวัสดิการพนักงานใหม่',
    'การใช้อุปกรณ์ป้องกันส่วนบุคคล',
    'การอพยพหนีไฟ',
    'ป้ายความปลอดภัยในโรงงาน',
    'การใช้ลิฟต์ขนของ',
];

const TYPES = [
    { value: 'media', label: 'สื่อ', tone: 'info' },
    { value: 'quiz', label: 'แบบทดสอบ', tone: 'warning' },
    { value: 'doc', label: 'เอกสาร', tone: 'neutral' },
];

const STATUSES = [
    { value: 'published', label: 'เผยแพร่แล้ว', tone: 'success' },
    { value: 'draft', label: 'ฉบับร่าง', tone: 'neutral' },
    { value: 'pending', label: 'รออนุมัติ', tone: 'warning' },
    { value: 'archived', label: 'เก็บถาวร', tone: 'info' },
];

const PREFIX = ['SAF', 'PDP', 'FIR', 'HLT', 'SVC', 'XLS', 'BIZ', 'HYG', 'INV', 'CRM', 'HRD', 'PPE', 'EVC', 'SGN', 'LFT'];

export const demoCourses = Array.from({ length: 30 }, (_, i) => {
    const n = i % NAMES.length;
    const round = Math.floor(i / NAMES.length) + 1;
    const learners = (i * 37 + 11) % 420;
    return {
        id: `course-${i + 1}`,
        code: `${PREFIX[n]}-${String(i + 1).padStart(3, '0')}`,
        name: round > 1 ? `${NAMES[n]} (รุ่น ${round})` : NAMES[n],
        type: TYPES[i % TYPES.length],
        status: STATUSES[(i * 3) % STATUSES.length],
        learners,
        updated: new Date(Date.UTC(2026, 9, 1 + ((i * 5) % 40))),
    };
});

export const formatDate = (d) =>
    d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });

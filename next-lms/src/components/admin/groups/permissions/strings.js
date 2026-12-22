// Thai copy for the group permissions screens (Figma section 604:67021
// "สิทธิ์ตามกลุ่ม (RBAC)"). The admin is Thai-only, like groups/strings.js.

export const p = {
    // Module names (catalogue keys → Thai). Figma R2.1 / R3.1; the rest follow the admin menu.
    module: {
        dashboard: 'แดชบอร์ด',
        users: 'ผู้ใช้',
        groups: 'กลุ่ม',
        course_categories: 'หมวดหมู่คอร์ส',
        courses: 'คอร์ส',
        enrolments: 'การลงทะเบียน',
        certificates: 'ใบประกาศ',
        certificate_templates: 'แม่แบบใบประกาศ',
        questionnaires: 'แบบสอบถาม',
        question_bank: 'คลังข้อสอบ',
        assessments: 'แบบประเมินทักษะ',
        media: 'สื่อ',
        media_categories: 'หมวดหมู่สื่อ',
        books: 'หนังสืออิเล็กทรอนิกส์',
        lesson_packages: 'ตัวสร้างบทเรียน',
        uploads: 'อัปโหลดไฟล์',
        reports: 'รายงาน',
        lrs: 'ข้อมูล xAPI (LRS)',
        audit_log: 'บันทึกการใช้งาน',
        ai_insights: 'AI และแชต',
        chat_kb: 'คลังความรู้แชตบอท',
        contact_messages: 'ข้อความติดต่อ',
        system: 'ตั้งค่าระบบ',
    },
    category: {
        people: 'ผู้ใช้และกลุ่ม',
        learning: 'คอร์สและการเรียน',
        content: 'เนื้อหา',
        testbank: 'คลังข้อสอบ',
        reports: 'รายงาน',
        system: 'ระบบ',
    },
    level: { off: 'ปิด', view: 'ดู', manage_own: 'จัดการของตัวเอง', manage_all: 'จัดการทั้งหมด' },
    levelReadOnly: { off: 'ปิด', view: 'ดู', manage_own: 'ดูเฉพาะของตัวเอง', manage_all: 'ดูทั้งหมด' },
    unsupported: '—',

    // R2.1 card
    cardTitle: 'สิทธิ์ของกลุ่ม',
    granted: (n, total) => `มีสิทธิ์ ${n} จาก ${total} โมดูล`,
    count: (n, total) => `${n}/${total}`,
    expand: (name) => `แสดง${name}`,
    collapse: (name) => `ซ่อน${name}`,
    toggleCategory: (name) => `ตั้งสิทธิ์ทั้งหมวด ${name}`,
    other: 'อื่น ๆ',
    otherReadOnly: 'อ่านอย่างเดียว',
    locked: 'ล็อก',
    lockedReason: 'สิทธิ์มาจากบทบาทผู้ดูแลระบบ',

    // R2.2 catalogue error
    catalogueError: 'โหลดรายการสิทธิ์ไม่สำเร็จ',
    retry: 'ลองอีกครั้ง',

    // Save bar
    dirtyModules: (n) => `แก้ไขแล้ว ${n} โมดูล`,
    dirtyFields: (names) => `แก้ไขแล้ว: ${names}`,
    dirtyBoth: (names, n) => `แก้ไขแล้ว: ${names} · ${n} โมดูล`,

    // R2.3 lowering confirm
    lowerTitle: (name) => `ลดสิทธิ์ของกลุ่ม ${name}`,
    affected: 'สมาชิกที่ได้รับผล',
    people: (n) => `${Number(n).toLocaleString('th-TH')} คน`,
    lowerWarning: (n) => `ผู้ใช้ ${Number(n).toLocaleString('th-TH')} คนจะต้องเข้าสู่ระบบใหม่ทันทีที่บันทึก`,
    lowerConfirm: (n) => `ลดสิทธิ์ ${n} โมดูล`,
    change: (from, to) => `${from} → ${to}`,
    moreChanges: (n) => `และอีก ${n} โมดูล`,
    statusRow: 'สถานะ',
    statusChange: 'ใช้งาน → ปิดใช้งาน',
    deactivateConfirm: 'ปิดใช้งานกลุ่ม',

    // R2.4 system group confirm
    systemTitle: (name) => `บันทึกสิทธิ์ของกลุ่มระบบ ${name}`,
    membersNow: 'สมาชิกตอนนี้',
    newMembers: 'สมาชิกใหม่',
    newMembersAuto: { INSTRUCTOR: 'ผู้ใช้ที่สร้างเป็นผู้สอนจะเข้ากลุ่มนี้อัตโนมัติ', LEARNER: 'ผู้ใช้ที่สร้างเป็นผู้เรียนจะเข้ากลุ่มนี้อัตโนมัติ' },
    systemWarning: (n) => `สิทธิ์นี้จะมีผลกับผู้ใช้ทั้งหมดในกลุ่ม (${Number(n).toLocaleString('th-TH')} คน) รวมถึงผู้ใช้ใหม่ที่ถูกเพิ่มอัตโนมัติ`,
    systemConfirm: 'บันทึกให้ทั้งกลุ่ม',

    // R2.6 not the main admin
    adminOnly: 'แก้ได้เฉพาะผู้ดูแลระบบหลัก',

    // R2.7 stale
    stale: 'มีผู้อื่นบันทึกกลุ่มนี้หลังคุณเปิดหน้า สิ่งที่คุณแก้ยังอยู่',
    reloadLatest: 'โหลดล่าสุด',
    dismiss: 'ปิด',

    // Results
    saved: 'บันทึกกลุ่มแล้ว',
    savedSignedOut: (n) => `บันทึกกลุ่มแล้ว ผู้ใช้ ${Number(n).toLocaleString('th-TH')} คนต้องเข้าสู่ระบบใหม่`,
    permissionsFailed: 'บันทึกสิทธิ์ไม่สำเร็จ',
    lockedError: 'สิทธิ์ของกลุ่มผู้ดูแลระบบแก้ไขไม่ได้',

    // R6.1 preview entry (feature-flagged, no backend yet)
    preview: 'ดูตัวอย่างสิทธิ์ของกลุ่มนี้',
    previewFailed: 'เริ่มดูตัวอย่างไม่สำเร็จ',

    // R1.1 list badges
    badgeSystem: 'ระบบ',
    badgeGranted: (n) => `มีสิทธิ์ ${n}`,
    badgeAll: 'ทุกโมดูล',

    // R3.1 effective permissions
    effectiveTitle: 'สิทธิ์ที่มีผล',
    effectiveCount: (n, total) => `มีสิทธิ์ ${n} จาก ${total} โมดูล`,
    effectiveCountShort: (n, total) => `${n}/${total} โมดูล`,
    onlyGranted: 'เฉพาะที่มีสิทธิ์',
    colModule: 'โมดูล',
    colRead: 'ดูได้',
    colWrite: 'แก้ไขได้',
    colSource: 'ได้จาก',
    scope: { all: 'ทั้งหมด', own: 'ของตัวเอง', none: '—' },
    sourceRole: (role) => `บทบาท · ${role}`,
    sourceRead: (label) => `ดู: ${label}`,
    sourceWrite: (label) => `แก้ไข: ${label}`,
    inactive: (name) => `${name} · ปิดใช้งาน`,
    role: { admin: 'ผู้ดูแลระบบ', instructor: 'ผู้สอน', learner: 'ผู้เรียน' },
    effectiveError: 'โหลดสิทธิ์ที่มีผลไม่สำเร็จ',
    effectiveEmpty: 'ผู้ใช้นี้ยังไม่มีสิทธิ์ในหลังบ้าน',
};

/** The option label for a column of a module (read-only modules say "ดู…"). */
export function levelLabel(moduleKey, level, readOnlyModules) {
    return (readOnlyModules.has(moduleKey) ? p.levelReadOnly : p.level)[level] || level;
}

/** Thai name of a module; an unknown key is shown as is (monospace on screen). */
export const moduleLabel = (key) => p.module[key] || key;
export const categoryLabel = (key) => p.category[key] || key;

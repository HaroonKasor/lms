// Thai strings for /my-courses (B2.2 a–h, B2.4). One dictionary per feature,
// so adding English later only adds a file. Wording for the cancel flow is
// the same as the course page (B2.4 from the course detail).

export const m = {
    pageTitle: 'คอร์สของฉัน',
    metaTitle: 'คอร์สของฉัน · GoSkillUp',
    tabsLabel: 'สถานะคอร์ส',
    tabs: {
        learning: 'กำลังเรียน',
        completed: 'จบแล้ว',
        pending: 'รออนุมัติ',
        cancelled: 'ยกเลิกแล้ว',
    },
    countLabel: (n) => `${n} คอร์ส`,
    sortLabel: 'เรียงตาม',
    sortPrefix: 'เรียงตาม:',
    sorts: {
        recent: 'เรียนล่าสุด',
        enrolled: 'ลงทะเบียนล่าสุด',
        ending: 'ใกล้สิ้นสุดรอบ',
        title: 'ชื่อคอร์ส',
    },
    listLabel: (tab) => `รายการคอร์ส${tab}`,
    loadingLabel: 'กำลังโหลดคอร์สของคุณ',

    // Row
    roundLine: (name, range) => [name, range].filter(Boolean).join(' · '),
    lastActive: (text) => `เรียนล่าสุด ${text}`,
    notStarted: 'ยังไม่เริ่มเรียน',
    requestedOn: (date) => `ส่งคำขอเมื่อ ${date}`,
    certificateIssued: 'ได้รับใบประกาศแล้ว',
    noCertificate: 'คอร์สนี้ไม่มีใบประกาศ',
    certificatePending: 'ยังไม่ได้รับใบประกาศ',
    percent: (n) => `${n}%`,
    lessonOf: (done, total) => `คลิป ${done} จาก ${total}`,
    lessonsLeft: (n) => `เหลืออีก ${n} คลิป`,
    completedPercent: 'เรียนจบแล้ว 100%',
    roundEnds: 'สิ้นสุดรอบ',
    noEnd: 'ไม่จำกัดเวลา',
    completedOn: 'จบเมื่อ',
    roundLabel: 'รอบเรียน',
    startsOn: (date) => `เริ่ม ${date}`,
    enrolledLabel: 'ลงทะเบียนเมื่อ',
    daysLeft: (n) => (n <= 0 ? 'สิ้นสุดวันนี้' : `เหลือ ${n} วัน`),
    ended: 'สิ้นสุดแล้ว',
    pendingApproval: 'รออนุมัติจากผู้ดูแล',
    cancelledStatus: 'ยกเลิกแล้ว',
    suspendedStatus: 'ถูกระงับ',
    progressLabel: (title) => `ความคืบหน้า ${title}`,

    // Actions
    continue: 'เรียนต่อ',
    viewCertificate: 'ดูใบประกาศ',
    viewCourse: 'ไปหน้าคอร์ส',
    viewResults: 'ดูผลแบบทดสอบ',
    rewatch: 'ทบทวนคลิป',
    cancelEnrolment: 'ยกเลิกลงทะเบียน',
    withdrawRequest: 'ยกเลิกคำขอ',
    rowMenu: (title) => `ตัวเลือกเพิ่มเติม ${title}`,

    // Empty states (B2.2e–h): a title and one action, no hint line
    empty: {
        learning: 'ยังไม่มีคอร์สที่กำลังเรียน',
        completed: 'ยังไม่มีคอร์สที่เรียนจบ',
        pending: 'ไม่มีคอร์สที่รออนุมัติ',
        cancelled: 'ไม่มีคอร์สที่ยกเลิก',
    },
    browseCourses: 'ดูคอร์สทั้งหมด',
    goLearning: 'ไปเรียนต่อ',

    // Error state
    loadError: 'โหลดคอร์สของคุณไม่สำเร็จ',
    loadErrorMessage: 'ตรวจการเชื่อมต่อแล้วกดลองใหม่',
    retry: 'ลองใหม่',

    // B2.4 confirm cancel
    confirmCancelTitle: 'ยกเลิกการลงทะเบียนคอร์สนี้',
    confirmWithdrawTitle: 'ยกเลิกคำขอลงทะเบียน',
    detailCourse: 'คอร์ส',
    detailRound: 'รอบเรียน',
    detailProgress: 'ความคืบหน้า',
    detailCertificate: 'ใบประกาศ',
    progressValue: (done, total, pct) => (total ? `${done} จาก ${total} คลิป (${pct}%)` : `${pct}%`),
    certificateStays: 'ใบประกาศที่ได้รับแล้วยังใช้ได้',
    cancelWarning: 'ความคืบหน้าและผลแบบทดสอบของคอร์สนี้จะถูกลบ ถ้าลงทะเบียนใหม่ต้องเริ่มต้นใหม่',
    withdrawWarning: 'คำขอนี้จะถูกยกเลิก ถ้าต้องการเรียนต้องส่งคำขอใหม่',
    keepEnrolment: 'ไม่ยกเลิก',
    confirmCancel: 'ยกเลิกลงทะเบียน',
    confirmWithdraw: 'ยกเลิกคำขอ',
    toastCancelled: 'ยกเลิกการลงทะเบียนแล้ว',
    toastWithdrawn: 'ยกเลิกคำขอแล้ว',

    // Cancel errors (the route's FORBIDDEN text is generic, so the code picks it)
    errors: {
        UNAUTHORIZED: 'เซสชันหมดอายุ เข้าสู่ระบบใหม่แล้วลองอีกครั้ง',
        FORBIDDEN: 'บัญชีนี้ยกเลิกการลงทะเบียนนี้ไม่ได้',
        ENROLLMENT_NOT_FOUND: 'ไม่พบการลงทะเบียนนี้ รีเฟรชหน้าแล้วลองใหม่',
        generic: 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง',
    },
};

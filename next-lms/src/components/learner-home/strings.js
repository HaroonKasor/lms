// Thai strings for the learner dashboard (B2.1 / B2.1b / B2.1c). One
// dictionary per feature, so adding English later only adds a file.

export const h = {
    metaTitle: 'หน้าหลัก · GoSkillUp',
    greeting: (name) => (name ? `สวัสดี ${name}` : 'สวัสดี'),
    welcome: (name) => (name ? `ยินดีต้อนรับ ${name}` : 'ยินดีต้อนรับ'),
    loadingLabel: 'กำลังโหลดหน้าหลัก',

    // Continue hero
    continueSection: 'เรียนต่อจากที่ค้างไว้',
    clipOf: (n, total, title) => [`คลิป ${n} จาก ${total}`, title].filter(Boolean).join(' · '),
    noContinue: 'ไม่มีคอร์สที่เรียนค้างไว้',
    browseCourses: 'ดูคอร์สทั้งหมด',

    // Weekly learning time
    weeklyTitle: 'เวลาเรียนสัปดาห์นี้',
    weeklyEmpty: 'ยังไม่มีข้อมูลเวลาเรียน',
    weeklyChart: 'เวลาเรียนรายวันสัปดาห์นี้',
    weeklyFooter: (avg, today) => `เฉลี่ย ${avg} ต่อวัน · วันนี้ ${today}`,
    minutesShort: (n) => `${n} นาที`,
    dayMinutes: (day, n) => `${day} ${n} นาที`,

    // My path
    pathTitle: 'เส้นทางของฉัน',
    pathDone: (done, total) => `เรียนจบ ${done} จาก ${total} คอร์ส`,
    pathContinue: 'ไปต่อ',
    pathView: 'ดูเส้นทาง',
    pathEmpty: 'ยังไม่ได้เริ่มเส้นทางการเรียน',
    pathChoose: 'เลือกเส้นทาง',
    stepDone: 'เรียนจบแล้ว',
    stepLearning: (pct) => `กำลังเรียน ${pct}%`,
    stepPending: 'รออนุมัติ',
    stepNext: 'ถัดไป',
    stepCertificate: 'ใบประกาศเส้นทาง',
    stepCertificateOpen: 'รับเมื่อจบครบ',
    stepCertificateDone: 'ได้รับแล้ว',
    stepCertificateMeta: 'ตรวจสอบได้ด้วย QR',
    stepsLabel: 'คอร์สในเส้นทาง',

    // Learning now
    learningTitle: 'กำลังเรียน',
    toMyCourses: 'ไปคอร์สของฉัน',
    learningEmpty: 'ยังไม่มีคอร์สที่กำลังเรียน',

    // Tasks
    tasksTitle: 'ต้องทำให้เสร็จ',
    tasksCount: (n) => `${n} รายการ`,
    tasksEmpty: 'ไม่มีงานค้าง',
    taskRoundEnds: (date) => `รอบเรียนจะสิ้นสุดวันที่ ${date}`,
    taskQuestionnaire: 'ทำแบบสอบถามหลังเรียน',
    taskLine: (course, round) => [course, round].filter(Boolean).join(' · '),
    daysLeft: (n) => (n <= 0 ? 'สิ้นสุดวันนี้' : `เหลือ ${n} วัน`),
    beforeCertificate: 'ก่อนรับใบประกาศ',

    // Certificates
    certificatesTitle: 'ใบประกาศล่าสุด',
    seeAll: 'ดูทั้งหมด',
    certificatesEmpty: 'ยังไม่มีใบประกาศ',
    certificateWord: 'ใบประกาศนียบัตร',
    pathCertificate: 'ใบประกาศเส้นทาง',
    viewCertificate: (title) => `ดูใบประกาศ ${title}`,
    verifyCode: 'รหัสตรวจสอบ',

    // Recommendations
    recommendTitle: 'แนะนำสำหรับคุณ',
    seeAllCourses: 'ดูคอร์สทั้งหมด',
    recommendEmpty: 'ยังไม่มีคอร์สแนะนำ',
    reasonCompleted: (title) => `เพราะคุณเรียน ${title} จบแล้ว`,
    reasonLearning: (title) => `เพราะคุณกำลังเรียน ${title}`,
    reasonPath: (title) => `อยู่ในเส้นทาง ${title}`,
    reasonPopular: 'คอร์สยอดนิยม',

    // New learner (B2.1b)
    startAssessment: 'ทำแบบทดสอบวัดระดับ',
    assessmentMeta: (questions, minutes) => [questions ? `${questions} ข้อ` : null, minutes ? `ประมาณ ${minutes} นาที` : null].filter(Boolean).join(' · '),
    forBeginners: 'แนะนำสำหรับเริ่มต้น',
    choosePath: 'เลือกเส้นทาง',
    pathCount: (n) => `มี ${n} เส้นทาง`,
    allCourses: 'ดูคอร์สทั้งหมด',
    courseCount: (n, free) => [`${n} คอร์ส`, free ? 'เรียนฟรี' : null].filter(Boolean).join(' · '),
    popularTitle: 'คอร์สยอดนิยมสำหรับผู้เริ่มต้น',
    popularEmpty: 'ยังไม่มีคอร์สที่เปิดสอน',

    // Errors
    loadError: 'โหลดหน้าหลักไม่สำเร็จ',
    loadErrorMessage: 'ตรวจการเชื่อมต่อแล้วกดลองใหม่',
    sectionError: 'โหลดส่วนนี้ไม่สำเร็จ',
    retry: 'ลองใหม่',
};

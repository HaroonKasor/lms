// Thai copy for lesson-package reading in the course player (Figma L9.1–L9.3)
// and the admin preview (Figma P2.4).

export const pk = {
    quizPage: 'แบบทดสอบ',
    untitledPage: 'หน้าไม่มีชื่อ',
    quizLabel: 'แบบทดสอบสั้น',
    check: 'ตรวจคำตอบ',
    correct: 'ถูกต้อง',
    incorrect: 'ยังไม่ถูก',
    firstAnswerCounts: 'คะแนนนับจากคำตอบแรกเท่านั้น',
    checkFailed: 'ตรวจคำตอบไม่สำเร็จ ลองใหม่อีกครั้ง',
    busyTitle: 'บันทึกคำตอบไม่สำเร็จ',
    busyMessage: 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่',

    // L9.1 / L9.3 sidebar rows
    packageRow: (title) => `แพ็กเกจบทเรียน · ${title}`,
    packagePages: (n) => `${Number(n || 0).toLocaleString('th-TH')} หน้า`,
    companionHeading: 'หนังสือประกอบ',
    bookMeta: (pages) => `${Number(pages || 0).toLocaleString('th-TH')} หน้า · PDF`,
    openBook: 'เปิดตัวอ่านหนังสือ',
    openBookFrom: (page) => `เปิดตัวอ่านหนังสือ · ต่อจากหน้า ${page}`,
    newTab: '(เปิดในแท็บใหม่)',
    packageDone: 'เรียนครบแล้ว',
    packageNotDone: 'ยังเรียนไม่ครบ',
    bookDone: 'อ่านครบแล้ว',
    bookNotDone: 'ยังอ่านไม่ครบ',
    companionsError: 'โหลดแพ็กเกจบทเรียนและหนังสือประกอบไม่สำเร็จ',

    // L9.2 package view
    pagesTab: 'หน้า',
    pagesList: 'หน้าในแพ็กเกจ',
    progressUnit: 'หน้า',
    pageOf: (page, total) => `หน้า ${page} จาก ${total}`,
    prevPage: 'หน้าก่อนหน้า',
    nextPage: 'หน้าถัดไป',
    backToClips: 'กลับไปที่คลิป',
    pageDone: 'อ่านแล้ว',
    pageNotDone: 'ยังไม่ได้อ่าน',
    pageCurrent: 'หน้าปัจจุบัน',
    quizKind: 'แบบทดสอบ',
    contentKind: 'เนื้อหา',
    loadError: 'โหลดแพ็กเกจบทเรียนไม่สำเร็จ',
    retry: 'ลองใหม่',
    saveFailed: 'บันทึกความคืบหน้าไม่สำเร็จ',
    completed: 'เรียนแพ็กเกจนี้ครบแล้ว',

    // P2.4 preview
    preview: 'ตัวอย่าง',
    desktop: 'คอมพิวเตอร์',
    mobile: 'มือถือ',
    backToEdit: 'กลับไปแก้ไข',
    previewDevice: 'ขนาดหน้าจอ',
    prev: 'ก่อนหน้า',
    next: 'ถัดไป',
};

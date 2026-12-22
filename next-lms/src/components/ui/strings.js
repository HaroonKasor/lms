// Default copy used inside the shared UI primitives.
// Thai only this round; an English dictionary can be added beside it later.
export const uiStrings = {
    th: {
        loading: 'กำลังดำเนินการ',
        selectPlaceholder: 'เลือก',
        noOptions: 'ไม่พบข้อมูล',

        // Overlays
        close: 'ปิด',
        cancel: 'ยกเลิก',
        typeToConfirm: (text) => `พิมพ์ “${text}” เพื่อยืนยัน`,
        typeMismatch: 'ข้อความยังไม่ตรง',

        // Toast
        notifications: 'การแจ้งเตือน',
        closeToast: 'ปิดการแจ้งเตือน',

        // Menu
        moreActions: 'ตัวเลือกเพิ่มเติม',

        // Pagination
        pagination: 'เลขหน้า',
        previousPage: 'หน้าก่อนหน้า',
        nextPage: 'หน้าถัดไป',
        goToPage: (page) => `ไปหน้า ${page}`,
        pageOf: (page, count) => `หน้า ${page} จาก ${count}`,
        range: (from, to, total, unit) => `${from}–${to} จาก ${total.toLocaleString('th-TH')} ${unit}`,
        rangeUnit: 'รายการ',
        pageSize: 'แสดงต่อหน้า',
        pageSizeOption: (n) => `${n} รายการ`,

        // List states
        emptyTitle: 'ยังไม่มีข้อมูล',
        noResultsTitle: 'ไม่พบข้อมูลที่ตรงกับตัวกรอง',
        errorTitle: 'โหลดข้อมูลไม่สำเร็จ',
        retry: 'ลองใหม่',

        // DataTable
        selectAll: 'เลือกทั้งหมดในหน้านี้',
        selectAllShort: 'เลือกทั้งหมด',
        selectRow: (name) => `เลือก ${name}`,
        selectedCount: (n) => `เลือกแล้ว ${n.toLocaleString('th-TH')} รายการ`,
        clearSelection: 'ล้างการเลือก',
        rowActions: (name) => `ตัวเลือกของ ${name}`,
        sortBy: (label) => `เรียงตาม${label}`,
        loadingRows: 'กำลังโหลดข้อมูล',

        // Stars
        ratingOutOf: (value) => `${value} จาก 5`,
        ratingInput: 'ให้คะแนน',
        ratingStar: (n) => `${n} ดาว`,

        // Progress
        progress: 'ความคืบหน้า',
        percent: (n) => `${n}%`,

        // Stepper
        steps: 'ขั้นตอน',
        stepDone: 'เสร็จแล้ว',
        stepError: 'มีข้อผิดพลาด',
        stepOf: (n, total) => `ขั้นที่ ${n} จาก ${total}`,

        // Dropzone
        dropPrompt: 'ลากไฟล์มาวาง หรือ',
        dropChoose: 'เลือกไฟล์',
        dropActive: 'วางไฟล์ที่นี่',
        dropWrongType: (accept) => `ไฟล์ประเภทนี้ใช้ไม่ได้ เลือกไฟล์ ${accept}`,
        dropTooLarge: (max) => `ไฟล์ใหญ่เกิน ${max} เลือกไฟล์ที่เล็กกว่านี้`,
        dropRemove: (name) => `นำ ${name} ออก`,
        dropCancel: 'ยกเลิกการอัปโหลด',
        dropReplace: 'เลือกไฟล์ใหม่',
        dropFailed: 'ตรวจไม่ผ่าน',
        dropOf: (done, total) => `${done} จาก ${total}`,
        dropUploading: (name, pct) => `กำลังอัปโหลด ${name} ${pct}%`,

        // QR code
        qrLabel: (value) => `คิวอาร์โค้ดของ ${value}`,
        qrDownload: 'ดาวน์โหลด PNG',
        qrTooLong: 'ข้อความยาวเกินกว่าจะสร้างคิวอาร์โค้ด',

        // Rich text editor
        rtBold: 'ตัวหนา',
        rtItalic: 'ตัวเอียง',
        rtList: 'รายการหัวข้อย่อย',
        rtNumbered: 'รายการลำดับเลข',
        rtLink: 'ลิงก์',
        rtLinkText: 'ข้อความลิงก์',
        rtToolbar: 'จัดรูปแบบข้อความ',
        rtWrite: 'เขียน',
        rtPreview: 'ดูตัวอย่าง',
        rtEmpty: 'ยังไม่มีข้อความ',
        rtListItem: 'รายการ',

        // Date range picker
        dateRange: 'ช่วงวันที่',
        datePlaceholder: 'เลือกช่วงวันที่',
        datePrevMonth: 'เดือนก่อนหน้า',
        dateNextMonth: 'เดือนถัดไป',
        dateToday: 'วันนี้',
        dateClear: 'ล้างวันที่',
        dateApply: 'ใช้ช่วงวันที่นี้',
        datePickEnd: 'เลือกวันสิ้นสุด',
        datePresets: 'ช่วงที่ใช้บ่อย',
        datePreset7: '7 วันล่าสุด',
        datePreset30: '30 วันล่าสุด',
        datePreset90: '90 วันล่าสุด',
        datePresetMonth: 'เดือนนี้',

        // Breadcrumb
        breadcrumb: 'เส้นทางหน้า',

        // Cards
        lessons: (n) => `${n} คลิป`,
        learners: (n) => `${n} คนเรียน`,
        free: 'ฟรี',
        statusEnrolled: 'กำลังเรียน',
        statusPending: 'รออนุมัติ',
        statusCompleted: 'เรียนจบแล้ว',
        learnedPercent: (n) => `เรียนแล้ว ${n}%`,
        lessonOf: (done, total) => `คลิป ${done} จาก ${total}`,
        lessonsLeft: (n) => `เหลืออีก ${n} คลิป`,
        continueEyebrow: 'เรียนต่อจากที่ค้างไว้',
        continueAction: 'เรียนต่อ',
        viewCourse: 'ดูหน้าคอร์ส',
        aboutMinutes: (text) => `ประมาณ ${text}`,
        coursesCount: (n) => `${n} คอร์ส`,
        viewPath: 'ดูเส้นทาง',
        pathProgress: (done, total) => `เรียนจบ ${done} จาก ${total} คอร์ส`,
        pathCertificate: 'ใบประกาศเส้นทาง',
        certificate: 'ใบประกาศนียบัตร',
        issuedOn: (date) => `ออกเมื่อ ${date}`,
        verifyCode: 'รหัสตรวจสอบ',
        downloadPdf: 'ดาวน์โหลด PDF',
        share: 'แชร์',
        copyVerifyLink: 'คัดลอกลิงก์ตรวจสอบ',
        linkCopied: 'คัดลอกลิงก์แล้ว',
        copyFailed: 'คัดลอกไม่สำเร็จ คัดลอกจากแถบที่อยู่แทน',
        viewCertificate: (title) => `ดูใบประกาศ ${title}`,
        certificateFor: 'มอบให้ไว้เพื่อแสดงว่า',
        completedCourse: 'ได้เรียนจบคอร์ส',
    },
};

export const t = uiStrings.th;

// Copy for my certificates (Figma B3.1 476:15331, B3.1b 476:15718, B3.1c
// 476:15869, B3.2 476:16286) and the certificate view (B5.5 209:4061).
// Thai only this round.

export const certificateStrings = {
    th: {
        metaTitle: 'ใบประกาศของฉัน · GoSkillUp',
        metaViewTitle: 'ใบประกาศ · GoSkillUp',

        title: 'ใบประกาศของฉัน',
        tabsLabel: 'ประเภทใบประกาศ',
        tabCourse: 'ใบประกาศคอร์ส',
        tabPath: 'ใบประกาศเส้นทาง',
        yearPrefix: 'ปี:',
        coursePrefix: 'คอร์ส:',
        all: 'ทั้งหมด',
        yearFilter: 'กรองตามปี',
        courseFilter: 'กรองตามคอร์ส',
        showing: (n) => `แสดง ${Number(n || 0).toLocaleString('th-TH')} ใบ`,
        pathBadge: (n) => (n ? `ใบประกาศเส้นทาง · ${n} คอร์ส` : 'ใบประกาศเส้นทาง'),

        // Card
        issuedOn: (date) => `ออกเมื่อ ${date}`,
        verifyCode: 'รหัสตรวจสอบ',
        downloadPdf: 'ดาวน์โหลด PDF',
        share: 'แชร์',
        copyLink: 'คัดลอกลิงก์ตรวจสอบ',
        openVerify: 'เปิดหน้าตรวจสอบใบประกาศ',
        shareLine: 'ส่งทาง LINE',
        shareEmail: 'ส่งทางอีเมล',
        shareLinkedIn: 'โพสต์บน LinkedIn',
        shareMenu: (title) => `แชร์ใบประกาศ ${title}`,
        view: (title) => `ดูใบประกาศ ${title}`,
        emailSubject: (title) => `ใบประกาศ ${title}`,
        emailBody: (url) => `ตรวจสอบใบประกาศของฉันได้ที่ ${url}`,

        // Toasts
        linkCopied: 'คัดลอกลิงก์ตรวจสอบแล้ว',
        copyFailed: 'คัดลอกไม่สำเร็จ เลือกลิงก์แล้วคัดลอกเองแทน',
        downloading: 'กำลังเตรียมไฟล์',
        pdfFallback: 'สร้าง PDF ไม่ได้ชั่วคราว เปิดหน้าพิมพ์ให้แทนแล้ว',
        pdfPopupBlocked: 'สร้าง PDF ไม่ได้ชั่วคราว เปิดหน้าใบประกาศแล้วกดพิมพ์แทน',
        pdfRateLimited: 'ดาวน์โหลดบ่อยเกินไป รอสักครู่แล้วลองใหม่',
        pdfUnavailable: 'ใบประกาศนี้ยังดาวน์โหลดไม่ได้',
        pdfFailed: 'ดาวน์โหลดไม่สำเร็จ ลองใหม่อีกครั้ง',

        // Pending
        pendingTitle: 'ตอบแบบสอบถามก่อนรับใบประกาศ',
        pendingAction: 'ตอบแบบสอบถาม',
        pendingFor: (course) => `ตอบแบบสอบถามของ ${course}`,

        // States
        empty: 'ยังไม่มีใบประกาศ',
        emptyPath: 'ยังไม่มีใบประกาศเส้นทาง',
        goLearn: 'ไปเรียนต่อ',
        noMatch: 'ไม่พบใบประกาศที่ตรงกับตัวกรอง',
        clearFilters: 'ล้างตัวกรอง',
        error: 'โหลดใบประกาศไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดใบประกาศ',

        // B5.5 view
        back: 'ใบประกาศ',
        certificate: 'ใบประกาศนียบัตร',
        givenTo: 'มอบให้ไว้เพื่อแสดงว่า',
        completedCourse: 'ได้เรียนจบคอร์ส',
        studyLine: (hours, date) => [hours ? `เวลาเรียน ${hours}` : null, date ? `วันที่ ${date}` : null].filter(Boolean).join(' · '),
        details: 'รายละเอียด',
        number: 'เลขที่',
        learner: 'ผู้เรียน',
        course: 'คอร์ส',
        hours: 'เวลาเรียน',
        completedOn: 'วันที่เรียนจบ',
        qrLabel: 'คิวอาร์โค้ดสำหรับตรวจสอบใบประกาศ',
        print: 'พิมพ์ใบประกาศ',
        viewError: 'โหลดใบประกาศไม่สำเร็จ',
        notFound: 'ไม่พบใบประกาศนี้',
        forbidden: 'ใบประกาศนี้เป็นของผู้เรียนคนอื่น เปิดดูได้เฉพาะเจ้าของ',
        unavailable: 'ใบประกาศนี้ยังไม่พร้อมให้ดู',
        hoursText: (h, m) => [h ? `${h} ชม.` : null, m || !h ? `${String(m).padStart(h ? 2 : 1, '0')} นาที` : null].filter(Boolean).join(' '),
    },
};

export const c = certificateStrings.th;

// Copy for learning paths (Figma B3.1 444:13721, B3.2 444:13941, B3.3 445:13860,
// B3.3b 445:14158, B3.3c 445:14262). Thai only this round.

export const pathStrings = {
    th: {
        metaListTitle: 'เส้นทางการเรียนรู้ · GoSkillUp',
        metaListDescription: 'เส้นทางการเรียนรู้ที่รวมคอร์สตามลำดับ เรียนจบแล้วได้ใบประกาศเส้นทาง',
        metaDetailTitle: (title) => `${title} · เส้นทางการเรียนรู้ · GoSkillUp`,

        listTitle: 'เส้นทางการเรียนรู้',
        pathCount: (n) => `${Number(n || 0).toLocaleString('th-TH')} เส้นทาง`,
        categories: 'หมวดหมู่',
        allCategories: 'ทั้งหมด',
        emptyAll: 'ยังไม่มีเส้นทางการเรียนรู้',
        emptyInCategory: 'ยังไม่มีเส้นทางในหมวดนี้',
        seeAllPaths: 'ดูเส้นทางทั้งหมด',
        listError: 'โหลดเส้นทางการเรียนรู้ไม่สำเร็จ',
        detailError: 'โหลดเส้นทางนี้ไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดเส้นทาง',
        audience: (text) => (/^สำหรับ/.test(text) ? text : `สำหรับ${text}`),

        // Detail
        breadcrumbAll: 'เส้นทางทั้งหมด',
        tag: 'เส้นทางการเรียนรู้',
        facts: 'ข้อมูลเส้นทาง',
        courses: (n) => `${Number(n || 0).toLocaleString('th-TH')} คอร์ส`,
        levelFact: (label) => `ระดับ${label}`,
        hasCertificate: 'มีใบประกาศเส้นทาง',
        coursesTitle: 'คอร์สในเส้นทาง',
        viewCourse: 'ดูคอร์ส',
        viewCourseNamed: (title) => `ดูคอร์ส ${title}`,
        learners: (n) => `${Number(n || 0).toLocaleString('th-TH')} คนเรียน`,
        stepLabel: (n) => `ลำดับที่ ${n}`,
        completedCourse: 'เรียนจบแล้ว',
        pathCertificate: 'ใบประกาศเส้นทาง',
        pathCertificateNote: (n) => `ได้เมื่อเรียนจบทั้ง ${n} คอร์ส · ตรวจสอบได้ด้วย QR`,
        certSectionTitle: 'ใบประกาศเมื่อจบทั้งเส้นทาง',
        certPoints: ['ได้เมื่อเรียนจบทุกคอร์สในเส้นทาง', 'มี QR และรหัสสำหรับตรวจสอบ', 'ใครก็ตรวจสอบได้โดยไม่ต้องล็อกอิน'],
        certPreviewLabel: 'ตัวอย่างหน้าตาใบประกาศเส้นทาง',
        certHeading: 'ใบประกาศนียบัตร',
        certGivenTo: 'มอบให้ไว้เพื่อแสดงว่า',
        certYourName: 'ชื่อของคุณ',
        certCompleted: 'ได้เรียนจบเส้นทาง',
        faqTitle: 'คำถามที่พบบ่อย',
        faq: (n, hasCertificate) => [
            { q: 'ต้องเรียนตามลำดับหรือไม่', a: 'แนะนำให้เรียนตามลำดับ แต่เลือกเริ่มจากคอร์สไหนก็ได้ในเส้นทาง' },
            ...(hasCertificate
                ? [
                      { q: 'ต้องเรียนครบทุกคอร์สไหม', a: `เรียนบางคอร์สได้ แต่ใบประกาศเส้นทางจะออกเมื่อเรียนจบครบทั้ง ${n} คอร์ส` },
                      { q: 'ใบประกาศเส้นทางต่างจากใบประกาศคอร์สอย่างไร', a: 'แต่ละคอร์สมีใบประกาศของตัวเอง ส่วนใบประกาศเส้นทางออกเพิ่มเมื่อจบทั้งเส้นทาง' },
                  ]
                : []),
            { q: 'ลงทะเบียนทั้งเส้นทางแล้วยกเลิกได้ไหม', a: 'ยกเลิกรายคอร์สได้ ความคืบหน้าของคอร์สที่ยกเลิกจะถูกลบ' },
        ],

        // Enrol (B3.3b / B3.3c)
        start: 'เริ่มเส้นทางนี้',
        enrolAllTitle: (n) => `ลงทะเบียนทั้ง ${n} คอร์ส`,
        enrolAllConfirm: (n) => `ลงทะเบียน ${n} คอร์ส`,
        approvalNote: 'บางคอร์สอาจต้องรออนุมัติ ระบบจะแจ้งสถานะแต่ละคอร์ส',
        enrolled: 'ลงทะเบียนเส้นทางแล้ว',
        progressText: (done, total) => `เรียนแล้ว ${done} จาก ${total} คอร์ส`,
        progressLabel: 'ความคืบหน้าของเส้นทาง',
        goFirst: 'ไปคอร์สแรก',
        continue: 'เรียนต่อ',
        viewCertificates: 'ดูใบประกาศ',
        pathDone: 'เรียนจบทั้งเส้นทางแล้ว',
        noCourses: 'เส้นทางนี้ยังไม่มีคอร์สที่เปิดให้เรียน',
        startFailed: 'ลงทะเบียนเส้นทางไม่สำเร็จ ลองใหม่อีกครั้ง',
        sessionExpired: 'เซสชันหมดอายุ เข้าสู่ระบบอีกครั้งเพื่อลงทะเบียน',
    },
};

export const p = pathStrings.th;

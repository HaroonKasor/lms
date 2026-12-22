// Landing page copy (Figma B0.1 402:11179 and the finder states H1–H3b
// 419:12635 / 419:12694 / 419:12796 / 419:12845). Thai only this round;
// English later only adds a sibling dictionary.

export const landingStrings = {
    meta: {
        title: 'GoSkillUp · เรียนฟรีทุกคอร์ส จบแล้วได้ใบประกาศที่ใครก็ตรวจสอบได้',
        description: 'คอร์สออนไลน์ฟรีทุกคอร์ส ดูคลิปตามลำดับ ถามผู้ช่วย AI ระหว่างเรียน ทำแบบทดสอบ แล้วรับใบประกาศที่ตรวจสอบได้ด้วย QR',
        ogTitle: 'GoSkillUp · เรียนฟรีทุกคอร์ส',
        siteName: 'GoSkillUp',
    },

    // 1 · Hero
    hero: {
        titleAccent: 'เรียนฟรี',
        titleRest: ' ทุกคอร์ส',
        titleLine2: 'จบแล้วได้ใบประกาศ',
        titleLine3: 'ที่ใครก็ตรวจสอบได้',
        startFree: 'เริ่มเรียนฟรี',
        facts: ['ฟรีทุกคอร์ส', 'ใบประกาศตรวจสอบได้', 'ผู้ช่วย AI ในบทเรียน', 'ถอดข้อความทุกคลิป'],
        factsLabel: 'จุดเด่นของ GoSkillUp',
    },

    // AI course finder
    finder: {
        tag: 'ถาม AI',
        inputLabel: 'ถาม AI หรือค้นหาคอร์ส',
        placeholder: 'อยากเรียนอะไร หรือเล่าเป้าหมาย เช่น อยากทำรายงานยอดขายด้วย Excel ให้เป็นภายใน 1 สัปดาห์',
        send: 'ส่งคำถาม',
        chipsLabel: 'ตัวอย่างคำถาม',
        chips: ['เริ่ม Excel จากศูนย์', 'อยากได้ใบประกาศ PDPA', 'ทักษะสำหรับหัวหน้างานใหม่', 'เตรียมตัวสัมภาษณ์งาน'],
        // H1 instant results
        suggestionsLabel: 'ผลลัพธ์ทันที',
        free: 'ฟรี',
        seeAllResults: (n) => `ดูผลค้นหาทั้งหมด (${n})`,
        // H3a
        thinking: 'กำลังหาคอร์สที่เหมาะกับเป้าหมายของคุณ',
        // H2
        relatedCourses: 'ดูคอร์สทั้งหมดที่เกี่ยวข้อง',
        total: (count, duration) => (duration ? `${count} คอร์ส · รวม ${duration}` : `${count} คอร์ส`),
        startPath: 'เริ่มเส้นทางนี้',
        recommendedPaths: 'เส้นทางที่แนะนำ',
        disclaimer: 'คำตอบจาก AI อาจคลาดเคลื่อน ควรตรวจสอบกับเนื้อหาคอร์ส',
        noMatch: 'ยังไม่พบคอร์สที่ตรงกับคำถามนี้',
        // H3b
        failed: 'ตอบคำถามไม่สำเร็จ ลองใหม่อีกครั้ง หรือค้นหาแบบปกติ',
        rateLimited: (wait) => `ถามผู้ช่วย AI บ่อยเกินไป ถามได้อีกครั้งในอีก ${wait} หรือค้นหาแบบปกติ`,
        dailyCap: 'วันนี้ผู้ช่วย AI ตอบครบจำนวนที่กำหนดแล้ว ลองค้นหาแบบปกติ',
        invalid: 'คำถามต้องยาว 1–500 ตัวอักษร',
        seconds: (n) => `${n} วินาที`,
        minutes: (n) => `${n} นาที`,
        moment: 'สักครู่',
        retry: 'ลองใหม่',
        normalSearch: 'ค้นหาแบบปกติ',
        // Live region
        announceResult: (n) => (n ? `แนะนำ ${n} รายการ` : 'ยังไม่พบคอร์สที่ตรงกับคำถามนี้'),
    },

    // Idle AI answer preview (right of the hero)
    preview: {
        label: 'ตัวอย่างคำตอบจาก AI',
        heading: (count, duration) => (duration ? `แนะนำ ${count} คอร์ส · รวม ${duration}` : `แนะนำ ${count} คอร์ส`),
        certificate: 'ใบประกาศ · ตรวจสอบได้ด้วย QR',
        startPath: 'เริ่มเส้นทางนี้',
        otherCourses: 'ดูคอร์สอื่น',
    },

    // 2 · Goals
    goals: {
        title: 'เลือกตามเป้าหมาย',
        items: [
            {
                key: 'beginner',
                title: 'เพิ่งเริ่มต้น',
                body: 'คอร์สสั้น 40–60 นาที เรียนจบได้ในวันเดียว ไม่ต้องมีพื้นฐาน',
                link: 'ดูคอร์สสำหรับมือใหม่',
                href: '/courses?level=beginner',
            },
            {
                key: 'certificate',
                title: 'อยากได้ใบประกาศไปใช้งาน',
                body: 'เรียนจบและผ่านแบบทดสอบ รับใบประกาศที่นายจ้างสแกน QR ตรวจสอบได้',
                link: 'ดูคอร์สที่มีใบประกาศ',
                href: '/courses',
            },
            {
                key: 'organization',
                title: 'องค์กรและทีม (ใช้ฟรี)',
                body: 'ลงทะเบียนพนักงานเป็นกลุ่ม แล้วดูความคืบหน้าของทั้งทีมได้',
                link: 'ติดต่อเรื่องใช้ในองค์กร',
                href: '/contact?topic=organization',
            },
        ],
    },

    // 3 · Free courses
    courses: {
        title: 'คอร์สเรียนฟรี',
        seeAll: 'ดูคอร์สทั้งหมด',
        all: 'ทั้งหมด',
        tabsLabel: 'หมวดหมู่คอร์ส',
        empty: 'ยังไม่มีคอร์สที่เปิดให้เรียน',
        error: 'โหลดคอร์สไม่สำเร็จ',
        loading: 'กำลังโหลดคอร์ส',
    },

    // 4 · Learning paths
    paths: {
        title: 'เส้นทางการเรียนรู้',
        seeAll: 'ดูเส้นทางทั้งหมด',
        tabsLabel: 'เส้นทางการเรียนรู้',
        meta: (count, duration, level) => [`${count} คอร์ส`, duration ? `รวม ${duration}` : null, level ? `ระดับ${level}` : null].filter(Boolean).join(' · '),
        start: 'เริ่มเส้นทางนี้',
        certificate: 'ใบประกาศเส้นทาง',
        certificateNote: 'ตรวจสอบได้ด้วย QR',
        step: (n) => `คอร์สที่ ${n}`,
        empty: 'ยังไม่มีเส้นทางการเรียนรู้',
        error: 'โหลดเส้นทางการเรียนรู้ไม่สำเร็จ',
        loading: 'กำลังโหลดเส้นทางการเรียนรู้',
    },

    // 5 · How it works
    steps: {
        title: 'เรียนกับเราเป็นยังไง',
        items: [
            { key: 'watch', title: 'ดูคลิป', body: 'ดูตามลำดับ ระบบจำจุดที่ดูค้างไว้ และมีข้อความถอดคำพูดให้ค้นหา', image: '/landing/step-watch.png' },
            { key: 'ask', title: 'ถาม AI ระหว่างเรียน', body: 'ถามเรื่องในคลิป AI ตอบจากเนื้อหาบทเรียน พร้อมเวลาให้กดไปดู', image: '/landing/step-ask-ai.png' },
            { key: 'quiz', title: 'ทำแบบทดสอบ', body: 'แบบทดสอบท้ายบท ทำซ้ำได้ตามจำนวนครั้งที่กำหนด', image: '/landing/step-quiz.png' },
            { key: 'certificate', title: 'ได้ใบประกาศที่ตรวจสอบได้', body: 'มี QR และเลขที่ ให้ใครก็ตรวจสอบได้', image: '/landing/step-certificate.png' },
        ],
        // the sample certificate drawn on the 3D card (Figma Learner/Certificate 200:2536)
        demo: { code: 'GSU-2569-00412', issuedAt: '27 ต.ค. 2569', learnerName: 'นภัสสร มีสุข', courseTitle: 'Excel พื้นฐานสำหรับงานประจำวัน' },
    },

    // 6 · Skill assessment band
    assessment: {
        title: 'ไม่รู้จะเริ่มตรงไหน',
        steps: ['ตอบ 10 ข้อ', 'ดูผลทันที', 'รับเส้นทางที่แนะนำ'],
        cta: 'ทำแบบทดสอบ 5 นาที',
        href: '/assessment',
    },

    // 7 · Instructors
    instructors: {
        title: 'ผู้สอน',
        seeAll: 'ดูผู้สอนทั้งหมด',
        courses: (n) => `${n} คอร์ส`,
        empty: 'ยังไม่มีผู้สอน',
        error: 'โหลดข้อมูลผู้สอนไม่สำเร็จ',
        loading: 'กำลังโหลดข้อมูลผู้สอน',
    },

    // 8 · Learner voices (real public reviews)
    reviews: {
        title: 'เสียงจากผู้เรียน',
        reviewCount: (course) => `รีวิวจากผู้เรียนคอร์ส ${course}`,
        average: 'คะแนนเฉลี่ยของคอร์สเดียวกัน',
        averageValue: (n) => `${n} / 5`,
        openCourses: 'คอร์สที่เปิดให้เรียนตอนนี้',
        empty: 'ยังไม่มีรีวิวจากผู้เรียน',
        error: 'โหลดรีวิวไม่สำเร็จ',
        loading: 'กำลังโหลดรีวิว',
        numbersLabel: 'ตัวเลขจากผู้เรียน',
    },

    // 9 · Certificate verification
    verify: {
        title: 'ใบประกาศที่ใครก็ตรวจสอบได้',
        points: ['มี QR บนใบประกาศทุกใบ', 'มีรหัสที่ใครก็ตรวจสอบได้', 'ระบุชั่วโมงเรียน วันที่ และชื่อคอร์ส'],
        inputLabel: 'เลขที่ใบประกาศ',
        placeholder: 'เลขที่ใบประกาศ เช่น GSU-2569-00412',
        submit: 'ตรวจสอบ',
        required: 'กรอกเลขที่ใบประกาศก่อนตรวจสอบ',
        illustration: 'ตัวอย่างใบประกาศนียบัตร',
    },

    // 10 · FAQ
    faq: {
        title: 'คำถามที่พบบ่อย',
        items: [
            { q: 'ใช้ฟรีจริงไหม มีค่าใช้จ่ายแอบแฝงหรือเปล่า', a: 'คอร์สทั้งหมดเรียนฟรี ไม่ต้องผูกบัตรเครดิต และไม่มีค่าธรรมเนียมออกใบประกาศ' },
            { q: 'ใบประกาศตรวจสอบได้อย่างไร', a: 'ใบประกาศแต่ละใบมีเลขที่และ QR กรอกเลขที่หรือสแกน QR ที่หน้าตรวจสอบใบประกาศ จะเห็นชื่อผู้เรียน คอร์ส และวันที่เรียนจบ' },
            { q: 'ผู้ช่วย AI ตอบจากอะไร', a: 'ตอบจากเนื้อหาและข้อความถอดคำพูดของคลิปที่กำลังดู พร้อมเวลาที่อ้างอิง คำตอบจาก AI อาจคลาดเคลื่อน ควรเทียบกับคลิป' },
            { q: 'ข้ามคลิปได้ไหม', a: 'คอร์สส่วนใหญ่เปิดคลิปตามลำดับ คลิปถัดไปปลดล็อกเมื่อดูคลิปก่อนหน้าจบ ผู้สอนอาจตั้งให้เปิดทุกคลิปได้' },
            { q: 'องค์กรใช้เรียนกับพนักงานได้ไหม', a: 'ได้ ติดต่อเราเพื่อลงทะเบียนพนักงานเป็นกลุ่ม และดูความคืบหน้าของทั้งทีม' },
        ],
    },

    // 11 · Closing CTA
    cta: {
        line1: 'เริ่มคลิปแรกได้เลย',
        line2: 'ไม่มีค่าใช้จ่าย',
        register: 'สมัครฟรี',
        organization: 'ใช้ในองค์กร ติดต่อเรา',
    },

    // Shared section states
    retry: 'ลองใหม่',
};

export default landingStrings;

// Copy for the skills assessment (Figma B8.1 446:14096, B8.2 446:14181,
// B8.2b 446:14426, B8.3 446:14252, B8.4 446:14515). Thai only this round.

export const assessmentStrings = {
    th: {
        metaTitle: (title) => `${title} · GoSkillUp`,
        metaFallbackTitle: 'แบบทดสอบวัดระดับ · GoSkillUp',
        metaDescription: 'ตอบคำถามสั้น ๆ แล้วรู้ระดับรายทักษะ พร้อมเส้นทางและคอร์สที่แนะนำ',

        // B8.1 intro
        tag: 'แบบทดสอบวัดระดับ',
        introTitle: ['รู้ระดับของตัวเอง', 'แล้วเลือกเส้นทางที่ใช่'],
        introLength: (n, minutes) => (minutes ? `${n} ข้อ ใช้เวลาประมาณ ${minutes} นาที` : `${n} ข้อ`),
        introNoLogin: 'ไม่ต้องล็อกอินก็ทำได้',
        introOutcome: 'ได้ระดับรายทักษะ และเส้นทางที่แนะนำ',
        startTest: 'เริ่มทำแบบทดสอบ',
        sampleTitle: 'ตัวอย่างผลที่คุณจะได้',
        noQuestions: 'ยังไม่มีคำถามในแบบทดสอบนี้',
        loadError: 'โหลดแบบทดสอบไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดแบบทดสอบ',

        // B8.2 question
        questionOf: (n, total) => `ข้อ ${n} จาก ${total}`,
        progressLabel: 'ความคืบหน้าของแบบทดสอบ',
        quit: 'ออกจากแบบทดสอบ',
        skip: 'ข้ามข้อนี้',
        back: 'ข้อก่อนหน้า',
        next: 'ถัดไป',
        finish: 'ดูผล',
        optionLetter: (i) => `${String.fromCharCode(65 + i)}.`,
        choices: 'ตัวเลือก',

        // B8.2b quit
        quitTitle: 'ออกจากแบบทดสอบตอนนี้?',
        quitBody: (done, total) => `ทำไปแล้ว ${done} จาก ${total} ข้อ ความคืบหน้าจะไม่ถูกบันทึก`,
        keepGoing: 'ทำต่อ',

        // Scoring
        scoring: 'กำลังคิดผล',
        scoreError: 'คิดผลไม่สำเร็จ',

        // B8.3 result
        resultTitle: 'ผลวัดระดับของคุณ',
        notSaved: 'ผลนี้ยังไม่ถูกบันทึก',
        loginToSave: 'เข้าสู่ระบบเพื่อบันทึก',
        saved: 'บันทึกผลแล้ว',
        skillsTitle: 'ระดับรายทักษะ',
        skillPercent: (name, pct) => `${name} ${pct}%`,
        levels: { beginner: 'เริ่มต้น', intermediate: 'ปานกลาง', advanced: 'ดี' },
        recommendedPath: 'เส้นทางที่แนะนำ',
        startPath: 'เริ่มเส้นทางนี้',
        seeAllPaths: 'ดูเส้นทางทั้งหมด',
        retake: 'ทำใหม่',
        coursesFirst: (n) => `${n} คอร์สที่ควรเริ่มก่อน`,
        pathMeta: (count, minutes, level) => [count ? `${count} คอร์ส` : null, minutes, level].filter(Boolean).join(' · '),

        // B8.4 save needs login
        saveTitle: 'เข้าสู่ระบบเพื่อบันทึกผล',
        loginWithEmail: 'เข้าสู่ระบบด้วยอีเมล',
        dontSave: 'ไม่บันทึก ดูผลต่อ',
        username: 'ชื่อผู้ใช้หรืออีเมล',
        password: 'รหัสผ่าน',
        loginAndSave: 'เข้าสู่ระบบและบันทึกผล',
        loginFailed: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”',
        loginUnverified: 'ยืนยันอีเมลก่อนเข้าสู่ระบบ ลิงก์ยืนยันอยู่ในอีเมลที่สมัครไว้',
        loginRateLimited: 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่',
        loginRequired: 'กรอกชื่อผู้ใช้และรหัสผ่าน',
        saveFailed: 'บันทึกผลไม่สำเร็จ ลองใหม่อีกครั้ง',
        savedToast: 'บันทึกผลแล้ว',

        errors: {
            RATE_LIMITED: 'ส่งคำตอบบ่อยเกินไป รอสักครู่แล้วลองใหม่',
            INVALID_ANSWERS: 'คำตอบไม่ตรงกับแบบทดสอบ เริ่มทำใหม่อีกครั้ง',
            NOT_FOUND: 'ไม่พบแบบทดสอบนี้แล้ว',
            INTERNAL_ERROR: 'ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่',
        },
    },
};

export const a = assessmentStrings.th;

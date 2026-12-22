// Copy for the post-course questionnaire (Figma L2.1 281:338, L2.3 382:39947,
// L2.4 382:40088, L2.2 281:464). Thai only this round.

export const questionnaireStrings = {
    th: {
        metaTitle: 'แบบสอบถามหลังเรียน · GoSkillUp',
        pageTitle: (course) => (course ? `แบบสอบถามหลังเรียน · ${course}` : 'แบบสอบถามหลังเรียน'),
        loadError: 'โหลดแบบสอบถามไม่สำเร็จ',
        retry: 'ลองใหม่',
        empty: 'แบบสอบถามนี้ยังไม่มีคำถาม',

        // L2.1
        scaleGroup: (text) => text,
        scaleValue: (value, label) => (label ? `${value} — ${label}` : String(value)),
        textPlaceholder: 'พิมพ์ความเห็นของคุณ',
        submit: 'ส่งแบบสอบถาม',
        submitting: 'กำลังส่ง',

        // L2.3 inline errors (one per question type)
        requiredScale: 'กรุณาเลือกคะแนน',
        requiredChoice: 'กรุณาเลือกคำตอบ',
        requiredText: 'กรุณากรอกคำตอบ',
        missingToast: (count) => `ยังไม่ได้ตอบคำถามที่ต้องตอบ ${Number(count || 0).toLocaleString('th-TH')} ข้อ`,

        // L2.2 / L2.4 / not eligible
        thanks: 'ขอบคุณสำหรับความเห็น',
        alreadyAnswered: 'คุณตอบแบบสอบถามนี้แล้ว',
        notEligible: 'ทำแบบสอบถามได้หลังเรียนจบคอร์ส',
        viewCertificates: 'ดูใบประกาศของฉัน',
        backHome: 'กลับไปหน้าหลัก',
        backToCourse: 'กลับไปที่คอร์ส',
        certificateAlt: (course) => `ใบประกาศคอร์ส ${course}`,
        certificateTitle: 'ใบประกาศนียบัตร',
        certificateGiven: 'มอบให้ไว้เพื่อแสดงว่า',
        certificateCompleted: 'ได้เรียนจบคอร์ส',

        errors: {
            INVALID_QUESTION: 'แบบสอบถามมีการเปลี่ยนแปลง โหลดหน้านี้ใหม่แล้วตอบอีกครั้ง',
            DUPLICATE_QUESTION: 'คำตอบซ้ำกัน โหลดหน้านี้ใหม่แล้วตอบอีกครั้ง',
            INVALID_ANSWER_TYPE: 'แบบสอบถามมีการเปลี่ยนแปลง โหลดหน้านี้ใหม่แล้วตอบอีกครั้ง',
            INVALID_SCALE_VALUE: 'คะแนนต้องอยู่ระหว่าง 1 ถึง 5',
            INVALID_OPTION: 'ตัวเลือกนี้ใช้ไม่ได้แล้ว โหลดหน้านี้ใหม่แล้วเลือกอีกครั้ง',
            INVALID_TEXT: 'ข้อความยาวเกิน 2,000 ตัวอักษร',
            INVALID_ANSWERS: 'ส่งคำตอบไม่สำเร็จ ลองอีกครั้ง',
            RATE_LIMITED: 'ส่งบ่อยเกินไป รอสักครู่แล้วลองอีกครั้ง',
            generic: 'ส่งแบบสอบถามไม่สำเร็จ ลองอีกครั้ง',
        },
    },
};

export const qs = questionnaireStrings.th;

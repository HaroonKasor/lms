// Copy for the course quiz (Figma L1.1 278:4, L1.2 278:111, L1.3 279:137,
// L1.4 279:239, L1.5 379:2199, L1.6 379:2450, L1.7 379:2703).
// Thai only this round; English is added as a sibling block later.

const n = (value) => Number(value || 0).toLocaleString('th-TH');

export const quizStrings = {
    th: {
        metaTitle: 'แบบทดสอบ · GoSkillUp',
        pageTitle: 'แบบทดสอบ',

        // Loading / list states
        loading: 'กำลังโหลดแบบทดสอบ',
        loadError: 'โหลดแบบทดสอบไม่สำเร็จ',
        retry: 'ลองใหม่',
        noQuizzes: 'คอร์สนี้ยังไม่มีแบบทดสอบ',
        noQuestions: 'แบบทดสอบนี้ยังไม่มีคำถาม',
        pickTitle: 'เลือกแบบทดสอบ',
        pickMeta: (pass, minutes) => (minutes ? `คะแนนผ่าน ${pass}% · ${n(minutes)} นาที` : `คะแนนผ่าน ${pass}%`),
        open: 'เปิดแบบทดสอบ',
        courseError: 'โหลดข้อมูลคอร์สไม่สำเร็จ',

        // L1.1 intro
        infoTitle: 'ข้อมูลแบบทดสอบ',
        tileQuestions: 'จำนวนข้อ',
        tileTime: 'เวลาที่ใช้ได้',
        tilePass: 'คะแนนผ่าน',
        tileAttempts: 'สิทธิ์ที่เหลือ',
        questionsValue: (count) => `${n(count)} ข้อ`,
        minutesValue: (minutes) => `${n(minutes)} นาที`,
        noTimeLimit: 'ไม่จำกัดเวลา',
        unlimited: 'ไม่จำกัด',
        attemptsLeftValue: (left, max) => `${n(left)} จาก ${n(max)} ครั้ง`,
        percent: (value) => `${value}%`,
        start: 'เริ่มทำแบบทดสอบ',
        starting: 'กำลังเริ่ม',
        resume: 'ทำต่อ',
        exhaustedStart: (max) => `ใช้สิทธิ์ครบ ${n(max)} ครั้งแล้ว`,
        backToCourse: 'กลับไปที่คอร์ส',
        pastTitle: 'ผลที่ผ่านมา',
        noPast: 'ยังไม่เคยทำแบบทดสอบนี้',
        attemptNo: (no) => `ครั้งที่ ${n(no)}`,
        attemptScore: (score, passed) => `${score}% · ${passed ? 'ผ่าน' : 'ไม่ผ่าน'}`,
        attemptTimedOut: 'หมดเวลา',
        bestScore: 'คะแนนสูงสุด',

        // L1.2 taking
        timeLeft: 'เหลือเวลา',
        timerLabel: (text) => `เหลือเวลา ${text}`,
        announceMinutes: (minutes) => `เหลือเวลา ${n(minutes)} นาที`,
        announceTimeUp: 'หมดเวลา ระบบกำลังส่งคำตอบ',
        questionOf: (index, total) => `ข้อ ${n(index)} จาก ${n(total)}`,
        flag: 'ทำเครื่องหมายไว้',
        unflag: 'เอาเครื่องหมายออก',
        prev: 'ข้อก่อนหน้า',
        next: 'ข้อถัดไป',
        navigatorTitle: 'รายการข้อสอบ',
        legendAnswered: (count) => `ตอบแล้ว ${n(count)} ข้อ`,
        legendUnanswered: (count) => `ยังไม่ตอบ ${n(count)} ข้อ`,
        legendFlagged: (count) => `ทำเครื่องหมายไว้ ${n(count)} ข้อ`,
        navItem: (index, answered, flagged, current) =>
            [`ข้อ ${n(index)}`, answered ? 'ตอบแล้ว' : 'ยังไม่ตอบ', flagged ? 'ทำเครื่องหมายไว้' : null, current ? 'ข้อปัจจุบัน' : null]
                .filter(Boolean)
                .join(', '),
        submit: 'ส่งคำตอบ',
        saveFailed: 'บันทึกคำตอบอัตโนมัติไม่สำเร็จ คำตอบยังอยู่ในหน้านี้และจะส่งไปพร้อมกันตอนกดส่งคำตอบ',
        fillPlaceholder: 'พิมพ์คำตอบ',
        mediaAlt: (index) => `ภาพประกอบข้อ ${n(index)}`,
        matchPlaceholder: 'เลือกคำตอบที่คู่กัน',
        unsupportedQuestion: 'ข้อนี้ตอบบนหน้านี้ไม่ได้',
        submitting: 'กำลังส่งคำตอบ',
        leaveWarning: 'ยังไม่ได้ส่งคำตอบ ถ้าออกจากหน้านี้ คำตอบที่ทำไว้จะหายไป',

        // L1.3 confirm
        confirmTitleUnanswered: (count) => `ส่งคำตอบทั้งที่ยังไม่ได้ตอบ ${n(count)} ข้อ?`,
        confirmTitleAll: (count) => `ส่งคำตอบทั้ง ${n(count)} ข้อ?`,
        rowUnanswered: 'ข้อที่ยังไม่ตอบ',
        rowTimeLeft: 'เวลาที่เหลือ',
        rowAttempt: 'ครั้งที่ทำ',
        flaggedSuffix: 'ทำเครื่องหมายไว้',
        unansweredList: (items) => `ข้อ ${items.join(', ')}`,
        durationLong: (minutes, seconds) => (minutes ? `${n(minutes)} นาที ${n(seconds)} วินาที` : `${n(seconds)} วินาที`),
        attemptOf: (no, max) => (max ? `${n(no)} จาก ${n(max)} ครั้ง` : `ครั้งที่ ${n(no)}`),
        confirmWarningBlank: 'ส่งแล้วแก้ไขไม่ได้ ข้อที่ว่างจะได้ 0 คะแนน',
        confirmWarning: 'ส่งแล้วแก้ไขไม่ได้',
        keepGoing: 'กลับไปทำต่อ',
        submitNow: 'ส่งคำตอบเลย',

        // Results L1.4–L1.7
        resultTitle: (title) => `ผล${title}`,
        // Report of one past attempt (product: launch → attempt → result → report)
        reportTitle: (no, title) => `ผล${title} · ครั้งที่ ${n(no)}`,
        viewReport: 'ดูผล',
        viewReportOf: (no) => `ดูผลครั้งที่ ${n(no)}`,
        backToQuiz: 'กลับไปหน้าแบบทดสอบ',
        reportLoading: 'กำลังโหลดผลแบบทดสอบ',
        reportLoadError: 'โหลดผลแบบทดสอบไม่สำเร็จ',
        reportNotFound: 'ไม่พบผลแบบทดสอบครั้งนี้',
        passed: 'ผ่านแล้ว',
        failed: 'ไม่ผ่าน',
        timedOutPill: 'หมดเวลา',
        correctOf: (correct, total) => `ตอบถูก ${n(correct)} จาก ${n(total)} ข้อ`,
        factPass: 'คะแนนผ่าน',
        factAttempt: 'ครั้งที่ทำ',
        factSubmitted: 'ส่งเมื่อ',
        factDuration: 'ใช้เวลา',
        durationMinutes: (minutes) => `${n(minutes)} นาที`,
        durationUnderMinute: 'ไม่ถึง 1 นาที',
        durationTimeUp: (text) => `${text} (หมดเวลา)`,
        toQuestionnaire: 'ไปทำแบบสอบถามหลังเรียน',
        retryLeft: (left) => `ทำอีกครั้ง · เหลือ ${n(left)} ครั้ง`,
        retryUnlimited: 'ทำอีกครั้ง',
        retryExhausted: (max) => `ทำอีกครั้ง · ครบ ${n(max)} ครั้งแล้ว`,
        timeUpBanner: (answered, blank) =>
            blank
                ? `หมดเวลา ระบบส่งคำตอบให้อัตโนมัติแล้ว ตอบไว้ ${n(answered)} ข้อ ส่วนอีก ${n(blank)} ข้อนับเป็นไม่ได้ตอบ`
                : `หมดเวลา ระบบส่งคำตอบให้อัตโนมัติแล้ว ตอบไว้ครบ ${n(answered)} ข้อ`,
        serverTimeoutBanner: 'ส่งคำตอบหลังหมดเวลา ระบบบันทึกครั้งนี้เป็นการหมดเวลาและไม่นับคะแนน',
        reviewTitle: 'เฉลยรายข้อ',
        reviewQuestion: (index, text) => `ข้อ ${n(index)}  ${text}`,
        yourAnswer: 'คำตอบของคุณ',
        answerKey: 'เฉลย',
        notAnswered: 'ไม่ได้ตอบ',
        correct: 'ถูก',
        wrong: 'ผิด',
        submitFailedTitle: 'ส่งคำตอบไม่สำเร็จ',
        submitRetry: 'ส่งคำตอบอีกครั้ง',

        // Errors (backend text wins when it is specific; these replace English legacy text)
        errors: {
            ATTEMPTS_EXHAUSTED: 'ใช้สิทธิ์ทำแบบทดสอบนี้ครบแล้ว',
            EMPTY_QUIZ: 'แบบทดสอบนี้ยังไม่มีคำถาม',
            TIME_LIMIT_EXCEEDED: 'หมดเวลาทำแบบทดสอบแล้ว',
            ENROLLMENT_REQUIRED: 'ต้องลงทะเบียนคอร์สนี้ก่อนทำแบบทดสอบ',
            NOT_FOUND: 'ไม่พบแบบทดสอบนี้',
            QUIZ_NOT_FOUND: 'ไม่พบแบบทดสอบนี้',
            INSUFFICIENT_QUESTIONS: 'แบบทดสอบนี้มีคำถามไม่พอ ติดต่อผู้สอน',
            ATTEMPT_EXPIRED: 'หมดเวลาทำแบบทดสอบแล้ว',
            RATE_LIMITED: 'เริ่มทำบ่อยเกินไป รอสักครู่แล้วลองอีกครั้ง',
            generic: 'ส่งคำตอบไม่สำเร็จ ลองอีกครั้ง',
        },
    },
};

export const q = quizStrings.th;

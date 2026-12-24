// Copy for the auth flows (Figma B7.1–B7.7, B8.1–B8.9). Thai only this
// round; an English dictionary can be added beside it later.

const th = {
    brand: 'GoSkillUp',
    or: 'หรือ',
    google: 'ดำเนินการต่อด้วย Google',
    email: 'อีเมล',
    emailPlaceholder: 'name@example.com',
    password: 'รหัสผ่าน',
    passwordPlaceholder: '••••••••••',
    showPassword: 'แสดงรหัสผ่าน',
    hidePassword: 'ซ่อนรหัสผ่าน',
    changeEmail: 'เปลี่ยนอีเมล',

    // B7.1 login
    loginTitle: 'เข้าสู่ระบบ',
    rememberMe: 'จำฉันไว้',
    forgotLink: 'ลืมรหัสผ่าน?',
    loginSubmit: 'เข้าสู่ระบบ',
    noAccount: 'ยังไม่มีบัญชี?',
    registerFree: 'สมัครฟรี',
    toastLoggedOut: 'ออกจากระบบแล้ว',
    unverifiedTitle: 'ยังไม่ได้ยืนยันอีเมล',
    unverifiedBody: 'เปิดลิงก์ยืนยันในอีเมลก่อนเข้าสู่ระบบ',
    resendVerification: 'ส่งอีเมลยืนยันอีกครั้ง',
    resendIn: (time) => `ส่งอีกครั้งใน ${time}`,
    toastVerificationSent: 'ส่งอีเมลยืนยันแล้ว ถ้าบัญชียังไม่ได้ยืนยัน',

    // Carousel (B7.1 slides)
    carouselLabel: 'สิ่งที่ทำได้บน GoSkillUp',
    slideOf: (n, total) => `สไลด์ ${n} จาก ${total}`,
    pause: 'หยุดเลื่อนอัตโนมัติ',
    play: 'เลื่อนอัตโนมัติ',
    slides: [
        { title: ['เรียนต่อจากที่ค้างไว้', 'ทุกอุปกรณ์'], body: 'เข้าสู่ระบบแล้วกลับมาเรียนต่อจากคลิปที่ค้างไว้ได้ทันที' },
        { title: ['ถาม AI ระหว่างเรียน', 'ตอบจากบทเรียนจริง'], body: 'คำตอบมาจากเนื้อหาของคลิปนั้น พร้อมเวลาให้กดย้อนดู' },
        { title: ['ใบประกาศที่ใครก็ตรวจได้', 'สแกน QR ยืนยันทันที'], body: 'ทุกใบมี QR และรหัส ตรวจสอบได้โดยไม่ต้องล็อกอิน' },
    ],
    demo: {
        continueTitle: 'เรียนต่อจากที่ค้างไว้',
        course: 'Excel พื้นฐานสำหรับงานประจำวัน',
        clip: 'คลิป 8 · จัดรูปแบบตามเงื่อนไข',
        percent: '58%',
        lastAsked: 'ล่าสุดที่ถาม AI',
        question: '"ตั้งกฎสีเขียวยังไง"',
        time: '04:10',
        certificates: 'ใบประกาศที่ได้แล้ว',
        certCount: '2 ใบ',
        askAi: 'ถาม AI',
        userQuestion: 'ใช้ SUM กับเซลล์ที่ไม่ติดกันได้ไหม',
        answer: 'ได้ ใส่เซลล์คั่นด้วยเครื่องหมายจุลภาค เช่น =SUM(A1, C1, E1) หรือกด Ctrl ค้างไว้แล้วคลิกเลือกทีละเซลล์',
        reference: 'อ้างอิงจากคลิป 05',
        times: ['03:12', '06:40'],
        certificate: 'ใบประกาศนียบัตร',
        certFor: 'มอบให้ไว้เพื่อแสดงว่า',
        recipient: 'นภัสสร มีสุข',
        certMeta: 'เวลาเรียน 2 ชม. 05 นาที · วันที่ 27 ตุลาคม 2569',
        signer: 'ปวีณา ทองดี',
        signerTitle: 'ผู้สอนประจำคอร์ส',
        sealVerified: 'ตรวจสอบได้',
        certNumber: 'GSU-2569-00412',
        tagline: 'โกสกิลอัป · เรียนให้เก่งขึ้นทุกวัน',
        completed: 'ได้เรียนจบคอร์ส',
        verified: 'ตรวจสอบแล้ว · ออกโดย GoSkillUp',
    },

    // B7.3 register
    registerTitle: 'สมัครสมาชิก',
    fullName: 'ชื่อ-นามสกุล',
    fullNamePlaceholder: 'ชื่อและนามสกุลของคุณ',
    acceptPrefix: 'ยอมรับ',
    terms: 'ข้อกำหนดการใช้งาน',
    and: 'และ',
    privacy: 'นโยบายความเป็นส่วนตัว',
    registerSubmit: 'สมัครฟรี',
    haveAccount: 'มีบัญชีแล้ว?',
    goLogin: 'เข้าสู่ระบบ',
    howTitle: 'เริ่มยังไง',
    howSteps: ['สมัครฟรี', 'เลือกคอร์สหรือเส้นทาง', 'เรียนจบได้ใบประกาศที่ตรวจสอบได้'],

    // B7.5 check email
    checkEmailTitle: 'ตรวจสอบอีเมลเพื่อยืนยัน',
    sentTo: 'ส่งลิงก์ยืนยันไปที่',
    resendEmail: 'ส่งอีเมลอีกครั้ง',
    resendEmailIn: (time) => `ส่งอีเมลอีกครั้งใน ${time}`,
    verifySteps: ['สมัครสมาชิก', 'ยืนยันอีเมล', 'เริ่มเรียน'],
    toastResent: 'ส่งอีเมลอีกครั้งแล้ว',

    // verify-email problems
    verifyInvalidTitle: 'ลิงก์ยืนยันใช้ไม่ได้',
    verifyExpiredTitle: 'ลิงก์ยืนยันหมดอายุ',
    verifyResendSubmit: 'ส่งลิงก์ยืนยันใหม่',
    verifyHelp: 'ดูวิธีแก้ในศูนย์ช่วยเหลือ',

    // B7.6 welcome
    welcomeTitle: (name) => (name ? `ยินดีต้อนรับ ${name}` : 'ยินดีต้อนรับ'),
    welcomeBody: 'ยืนยันอีเมลเรียบร้อยแล้ว',
    goHome: 'ไปหน้าหลักของฉัน',
    backToWhereYouWere: 'กลับไปหน้าที่ค้างไว้',
    startTitle: 'เริ่มที่ไหนดี',
    startOptions: [
        { href: '/assessment', label: 'ทำแบบทดสอบวัดระดับ', icon: 'assessment' },
        { href: '/paths', label: 'ดูเส้นทางการเรียนรู้', icon: 'paths' },
        { href: '/courses', label: 'ดูคอร์สทั้งหมด', icon: 'courses' },
    ],

    // B7.7 session expired
    expiredTitle: 'เซสชันหมดอายุ',
    expiredBody: 'เข้าสู่ระบบอีกครั้งเพื่อทำต่อ',
    reloginTitle: 'เข้าสู่ระบบอีกครั้ง',
    reloginSubmit: 'เข้าสู่ระบบอีกครั้ง',
    notYou: 'ไม่ใช่คุณ?',
    otherAccount: 'ใช้บัญชีอื่น',
    toastRelogged: 'เข้าสู่ระบบแล้ว ทำรายการต่อได้เลย',

    // B8.1 / B8.3 forgot
    forgotTitle: 'ลืมรหัสผ่าน',
    forgotSubmit: 'ส่งลิงก์ตั้งรหัสผ่านใหม่',
    remembered: 'จำได้แล้ว?',
    resetSteps: ['ขอลิงก์', 'ตรวจอีเมล', 'ตั้งรหัสใหม่'],
    checkInboxTitle: 'ตรวจสอบอีเมลของคุณ',
    checkInboxBody: 'ถ้าอีเมลนี้มีบัญชี เราจะส่งลิงก์ไปให้',
    sendAgainIn: (time) => `ส่งอีกครั้งใน ${time}`,
    sendAgain: 'ส่งอีกครั้ง',

    // B8.6 / B8.9 reset
    resetTitle: 'ตั้งรหัสผ่านใหม่',
    newPassword: 'รหัสผ่านใหม่',
    strengthLabel: 'ความปลอดภัย',
    strength: ['อ่อน', 'ปานกลาง', 'ดี', 'แข็งแรง'],
    strengthText: (label) => `ความปลอดภัย: ${label}`,
    resetSubmit: 'บันทึกรหัสผ่านใหม่',
    resetDoneTitle: 'เปลี่ยนรหัสผ่านแล้ว',
    resetDoneBody: ['เราออกจากระบบทุกอุปกรณ์ให้แล้ว', 'เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย'],
    resetLinkBadTitle: 'ลิงก์ตั้งรหัสผ่านใช้ไม่ได้',
    requestNewLink: 'ขอลิงก์ใหม่',

    // Password policy (same rules as lib/validation/register.js)
    rules: {
        length: 'อย่างน้อย 8 ตัวอักษร',
        maxLength: 'ไม่เกิน 72 ตัวอักษร',
        lettersAndDigits: 'มีทั้งตัวอักษรและตัวเลข',
        noSpaces: 'ไม่มีช่องว่าง',
    },
    ruleMet: 'ผ่าน',
    ruleNotMet: 'ยังไม่ผ่าน',

    // Forced password change (/profile/change-password; the proxy sends a
    // must-change session here and blocks every other page and API)
    forcedTitle: 'เปลี่ยนรหัสผ่านก่อนใช้งาน',
    currentPassword: 'รหัสผ่านปัจจุบัน',
    confirmNewPassword: 'ยืนยันรหัสผ่านใหม่',
    forcedSubmit: 'บันทึกรหัสผ่านใหม่',
    forcedLogout: 'ออกจากระบบ',
    forcedLogoutFailed: 'ออกจากระบบไม่สำเร็จ ลองใหม่อีกครั้ง',
    forcedDone: 'เปลี่ยนรหัสผ่านแล้ว กำลังพาไปต่อ…',

    // Field errors
    errors: {
        emailRequired: 'กรอกอีเมล',
        emailInvalid: 'รูปแบบอีเมลไม่ถูกต้อง ตัวอย่าง name@example.com',
        emailTaken: 'อีเมลนี้มีบัญชีแล้ว เข้าสู่ระบบ หรือใช้ “ลืมรหัสผ่าน?”',
        passwordRequired: 'กรอกรหัสผ่าน',
        passwordLength: 'รหัสผ่านต้องยาว 8–72 ตัวอักษร',
        passwordSpaces: 'รหัสผ่านต้องไม่มีช่องว่าง',
        passwordMix: 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข',
        fullNameRequired: 'กรอกชื่อ-นามสกุล',
        fullNameLength: 'ชื่อ-นามสกุลยาว 2–100 ตัวอักษร',
        termsRequired: 'ยอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัวก่อนสมัคร',
        credentialsRequired: 'กรอกอีเมลและรหัสผ่าน',
        // Same neutral meaning as the login API's 401 INVALID_CREDENTIALS: never
        // says whether the account exists or is locked.
        invalidCredentials: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”',
        wrongCurrentPassword: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
        loginNetworkBusy: 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่',
        loginNetworkBusyFor: (wait) => `มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก ลองใหม่ได้ในอีก ${wait}`,
        accountClosed: 'บัญชีนี้ถูกปิดแล้ว ติดต่อผู้ดูแลระบบถ้าต้องการเปิดใช้อีกครั้ง',
        rateLimited: 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่',
        rateLimitedFor: (wait) => `ลองบ่อยเกินไป ลองใหม่ได้ในอีก ${wait}`,
        deliveryUnavailable: 'ส่งอีเมลไม่ได้ในตอนนี้ กด “ส่งอีเมลอีกครั้ง” ภายหลัง',
        resetLinkInvalid: 'ลิงก์นี้หมดอายุหรือถูกใช้ไปแล้ว ขอลิงก์ใหม่ได้เลย',
        generic: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง',
        currentRequired: 'กรอกรหัสผ่านปัจจุบัน',
        sameAsCurrent: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน',
        confirmRequired: 'กรอกรหัสผ่านใหม่อีกครั้ง',
        confirmMismatch: 'รหัสผ่านทั้งสองช่องไม่ตรงกัน',
        noPasswordSet: 'บัญชีนี้ยังไม่มีรหัสผ่าน ออกจากระบบแล้วใช้ “ลืมรหัสผ่าน?” เพื่อตั้งรหัสผ่าน',
    },
    waitMinutes: (n) => `${n} นาที`,
    waitSeconds: (n) => `${n} วินาที`,

    // Google redirect errors (/login?error=…)
    googleErrors: {
        google_not_configured: 'ยังเข้าสู่ระบบด้วย Google ไม่ได้ ใช้อีเมลและรหัสผ่านแทน',
        google_access_denied: 'ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว',
        google_email_unverified: 'อีเมล Google นี้ยังไม่ได้ยืนยันกับ Google ยืนยันก่อนแล้วลองใหม่',
        google_identity_conflict: 'อีเมลนี้ผูกกับบัญชีอื่นอยู่ เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน',
        fallback: 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง',
    },
};

// English wording for the login errors above (full dictionary comes later).
export const en = {
    errors: {
        invalidCredentials: 'Incorrect username or password. If you have tried several times, please wait a moment or use “Forgot password”.',
        loginNetworkBusy: 'There are many sign-in attempts from this network. Please wait a moment.',
    },
};

export const s = th;
export default th;

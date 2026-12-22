// Copy for the app shells and system pages. Thai only this round.
export const shellStrings = {
    brand: 'GoSkillUp',
    tagline: 'โกสกิลอัป · เรียนให้เก่งขึ้นทุกวัน',
    home: 'หน้าแรก',
    skipToContent: 'ข้ามไปเนื้อหาหลัก',
    mainNav: 'เมนูหลัก',
    openMenu: 'เปิดเมนู',
    menu: 'เมนู',
    search: 'ค้นหาคอร์ส',
    searchSubmit: 'ค้นหา',

    // Public
    publicNav: [
        { href: '/', label: 'หน้าแรก' },
        { href: '/courses', label: 'คอร์สทั้งหมด' },
        { href: '/verify', label: 'ตรวจสอบใบประกาศ' },
    ],
    login: 'เข้าสู่ระบบ',
    register: 'สมัครฟรี',

    // Learner
    learnerNav: [
        { href: '/dashboard', label: 'หน้าหลัก' },
        { href: '/courses', label: 'คอร์สทั้งหมด' },
        { href: '/my-courses', label: 'คอร์สของฉัน' },
        { href: '/books', label: 'หนังสือ' },
        { href: '/certificates', label: 'ใบประกาศ' },
    ],
    notifications: 'การแจ้งเตือน',
    notificationsUnread: (n) => `การแจ้งเตือน ยังไม่อ่าน ${n} รายการ`,
    userMenu: (name) => `เมนูบัญชีของ ${name}`,
    profile: 'โปรไฟล์',
    myCertificates: 'ใบประกาศของฉัน',
    admin: 'หลังบ้าน',
    learnerView: 'ดูหน้าผู้เรียน',
    logout: 'ออกจากระบบ',
    logoutFailed: 'ออกจากระบบไม่สำเร็จ ลองใหม่อีกครั้ง',

    // Admin
    adminNav: 'เมนูหลังบ้าน',
    collapseSidebar: 'ย่อเมนูข้าง',
    expandSidebar: 'ขยายเมนูข้าง',
    language: 'ไทย',

    // Footer
    footerLearn: 'เรียน',
    footerHelp: 'ช่วยเหลือ',
    footerLearnLinks: [
        { href: '/courses', label: 'คอร์สทั้งหมด' },
        { href: '/courses#categories', label: 'หมวดหมู่' },
        { href: '/verify', label: 'ตรวจสอบใบประกาศ' },
    ],
    footerHelpLinks: [
        { href: '/help', label: 'ศูนย์ช่วยเหลือ' },
        { href: '/about', label: 'เกี่ยวกับเรา' },
        { href: '/contact', label: 'ติดต่อเรา' },
    ],
    orgPrompt: 'สนใจใช้ระบบนี้ในองค์กร',
    contact: 'ติดต่อเรา',
    copyright: (year) => `© ${year} GoSkillUp`,
    privacy: 'นโยบายความเป็นส่วนตัว',
    terms: 'ข้อกำหนดการใช้งาน',
    cookieSettings: 'ตั้งค่าคุกกี้',

    // Player / reader
    back: 'ย้อนกลับ',
    lessonsProgress: (done, total) => `${done}/${total} คลิป`,
    pagesProgress: (done, total) => `${done}/${total} หน้า`,
    courseProgress: 'ความคืบหน้าของคอร์ส',
    panel: 'แผงข้าง',
    bookshelf: 'ชั้นหนังสือ',

    // Cookie bar
    cookieMessage: 'เราใช้คุกกี้ที่จำเป็นเพื่อให้เว็บทำงาน และคุกกี้อื่นเมื่อคุณอนุญาตเท่านั้น',
    cookiePolicy: 'นโยบายคุกกี้',
    cookieSettingsShort: 'ตั้งค่า',
    cookieReject: 'ปฏิเสธที่ไม่จำเป็น',
    cookieAccept: 'ยอมรับทั้งหมด',
    cookieBar: 'การใช้คุกกี้',

    // Loader
    loading: 'กำลังโหลด',

    // Error pages
    error404Eyebrow: 'ข้อผิดพลาด 404',
    error404Title: 'ไม่พบหน้านี้',
    goHome: 'กลับหน้าแรก',
    browseCourses: 'ดูคอร์สทั้งหมด',
    error500Eyebrow: 'ข้อผิดพลาด 500',
    error500Title: 'ระบบขัดข้อง',
    retry: 'ลองใหม่',
    reference: 'รหัสอ้างอิง',
    copyReference: 'คัดลอกรหัสอ้างอิง',
    copied: 'คัดลอกแล้ว',

    // Maintenance
    maintenanceTitle: 'ปิดปรับปรุงระบบชั่วคราว',
    maintenanceBack: 'คาดว่ากลับมา',
    maintenanceStatus: 'สถานะ: กำลังปรับปรุง',
    maintenanceAdmin: 'สำหรับผู้ดูแลระบบ',
    timeSuffix: 'น.',
};

export const s = shellStrings;

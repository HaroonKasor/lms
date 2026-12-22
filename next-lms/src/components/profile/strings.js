// Copy for the profile pages (Figma B9.1–B9.7). Thai only this round, like
// the other learner pages. B9.6 / B9.7 say "ปิดบัญชี" (close), never "ลบ":
// the owner decided accounts are closed and kept, and an admin can reopen them.

export const profileStrings = {
    th: {
        metaTitle: 'โปรไฟล์ · GoSkillUp',
        title: 'โปรไฟล์',
        nav: 'เมนูโปรไฟล์',
        sections: {
            personal: 'ข้อมูลส่วนตัว',
            security: 'ความปลอดภัย',
            notifications: 'การแจ้งเตือน',
            data: 'ข้อมูลของฉัน',
        },
        loading: 'กำลังโหลดโปรไฟล์',
        loadError: 'โหลดข้อมูลโปรไฟล์ไม่สำเร็จ',
        retry: 'ลองใหม่',

        // B9.1–B9.3 personal
        personalTitle: 'ข้อมูลส่วนตัว',
        avatarLabel: 'รูปโปรไฟล์',
        avatarPrompt: 'ลากรูปมาวาง หรือ',
        avatarTooLargeShort: 'ใหญ่เกินกำหนด',
        avatarAccept: 'JPG, PNG, WebP',
        avatarLimit: 'JPG, PNG, WebP · สูงสุด 5 MB',
        avatarSaved: 'เปลี่ยนรูปโปรไฟล์แล้ว',
        avatarFailed: 'อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง',
        avatarTooLarge: 'ไฟล์ใหญ่เกิน 5 MB เลือกไฟล์ที่เล็กกว่านี้',
        avatarWrongType: 'ใช้ได้เฉพาะไฟล์ JPG, PNG หรือ WebP',
        avatarMismatch: 'ไฟล์นี้ไม่ใช่รูปภาพที่ถูกต้อง',
        avatarRemove: 'ลบรูป',
        avatarRemoved: 'ลบรูปโปรไฟล์แล้ว',
        avatarRemoveTitle: 'ลบรูปโปรไฟล์',
        avatarRemoveWarn: 'ระบบจะแสดงอักษรย่อชื่อแทนรูป',
        firstName: 'ชื่อ',
        lastName: 'นามสกุล',
        displayName: 'ชื่อที่แสดง',
        phone: 'เบอร์โทรศัพท์',
        phonePlaceholder: '08x-xxx-xxxx',
        organization: 'หน่วยงาน',
        organizationPlaceholder: 'ชื่อบริษัทหรือสถานศึกษา',
        position: 'ตำแหน่ง',
        positionPlaceholder: 'เช่น เจ้าหน้าที่ฝ่ายบุคคล',
        save: 'บันทึก',
        saved: 'บันทึกแล้ว',
        required: (label) => `กรอก${label}`,
        tooLong: (label, max) => `${label}ยาวได้ไม่เกิน ${max} ตัวอักษร`,
        invalidField: (label) => `${label}ไม่ถูกต้อง`,

        // B9.4 security
        passwordTitle: 'เปลี่ยนรหัสผ่าน',
        currentPassword: 'รหัสผ่านปัจจุบัน',
        newPassword: 'รหัสผ่านใหม่',
        confirmPassword: 'ยืนยันรหัสผ่านใหม่',
        changePassword: 'เปลี่ยนรหัสผ่าน',
        passwordChanged: 'เปลี่ยนรหัสผ่านแล้ว',
        passwordMismatch: 'รหัสผ่านใหม่สองช่องไม่ตรงกัน',
        currentRequired: 'กรอกรหัสผ่านปัจจุบัน',
        rules: {
            length: 'อย่างน้อย 8 ตัวอักษร',
            mix: 'มีทั้งตัวอักษรและตัวเลข',
            notEmail: 'ไม่ตรงกับอีเมล',
            notCurrent: 'ไม่ซ้ำกับรหัสผ่านเดิม',
        },
        ruleMet: 'ผ่าน',
        ruleNotMet: 'ยังไม่ผ่าน',
        googleTitle: 'บัญชี Google',
        googleConnected: 'เชื่อมต่อแล้ว · ใช้เข้าสู่ระบบได้',
        googleUnlink: 'ยกเลิกการเชื่อมต่อ',
        googleUnlinkTitle: 'ยกเลิกการเชื่อมต่อบัญชี Google',
        googleUnlinkWarn: 'หลังยกเลิก เข้าสู่ระบบด้วย Google ไม่ได้ ใช้อีเมลและรหัสผ่านแทน',
        googleUnlinked: 'ยกเลิกการเชื่อมต่อ Google แล้ว',
        googleNeedsPassword: 'ตั้งรหัสผ่านก่อน จึงจะยกเลิกการเชื่อมต่อ Google ได้',
        googleNotLinked: 'บัญชีนี้ไม่ได้เชื่อมต่อกับ Google แล้ว',
        devicesTitle: 'อุปกรณ์ที่เข้าสู่ระบบ',
        signOutAll: 'ออกจากระบบทุกอุปกรณ์',
        signOutAllTitle: 'ออกจากระบบทุกอุปกรณ์',
        signOutAllWarning: 'ทุกอุปกรณ์รวมถึงเครื่องนี้จะต้องเข้าสู่ระบบใหม่',
        signedOutAll: 'ออกจากระบบทุกอุปกรณ์แล้ว',

        // B9.5 notifications
        notificationsTitle: 'อีเมลแจ้งเตือน',
        prefs: {
            courseReminders: { label: 'คอร์สใกล้หมดเวลาเรียน', toast: 'อีเมลคอร์สใกล้หมดเวลาเรียน' },
            newCourseAnnouncements: { label: 'มีคอร์สใหม่', toast: 'อีเมลคอร์สใหม่' },
            certificateIssued: { label: 'ได้รับใบประกาศ', toast: 'อีเมลใบประกาศ' },
        },
        prefOn: (what) => `เปิด${what}แล้ว`,
        prefOff: (what) => `ปิด${what}แล้ว`,

        // B9.6 my data
        exportTitle: 'ดาวน์โหลดข้อมูลของฉัน',
        exportRow: 'ข้อมูลทั้งหมดในบัญชี',
        exportHint: 'โปรไฟล์ ความคืบหน้า ใบประกาศ และรีวิว · ไฟล์ JSON',
        download: 'ดาวน์โหลด',
        downloaded: 'ดาวน์โหลดข้อมูลแล้ว',
        exportFailed: 'ดาวน์โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง',
        closeTitle: 'ปิดบัญชี',
        closeRow: 'ปิดบัญชีนี้',
        closeHint: 'เข้าสู่ระบบไม่ได้อีก ข้อมูลการเรียนและใบประกาศยังเก็บไว้',
        closeButton: 'ปิดบัญชี',

        // B9.7 close account (confirm)
        closeDialogTitle: 'ปิดบัญชี',
        closeAccount: 'บัญชี',
        closeWhat: 'สิ่งที่จะเกิดขึ้น',
        closeEffects: [
            'เข้าสู่ระบบด้วยบัญชีนี้ไม่ได้',
            'ออกจากระบบทุกอุปกรณ์ทันที',
            'ความคืบหน้า ใบประกาศ และรีวิวยังเก็บไว้ ลิงก์ตรวจสอบใบประกาศยังใช้ได้',
        ],
        closeWarning: 'ต้องการใช้บัญชีนี้อีกครั้ง ติดต่อผู้ดูแลระบบเพื่อเปิดบัญชีคืน',
        closePassword: 'ใส่รหัสผ่านเพื่อยืนยัน',
        closePasswordRequired: 'กรอกรหัสผ่านเพื่อยืนยัน',
        closePhrase: 'ปิดบัญชี',
        closeConfirm: 'ปิดบัญชี',
        cancel: 'ยกเลิก',

        // After closing
        closedTitle: 'ปิดบัญชีแล้ว',
        closedBody: 'ข้อมูลการเรียนและใบประกาศของคุณยังเก็บไว้ทั้งหมด หากต้องการใช้บัญชีนี้อีกครั้ง ติดต่อผู้ดูแลระบบเพื่อเปิดบัญชีคืน',
        closedHome: 'ไปหน้าแรก',
        closedContact: 'ติดต่อผู้ดูแล',

        rateLimited: 'ทำรายการบ่อยเกินไป รอสักครู่แล้วลองใหม่',
        failed: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง',
    },
};

export const p = profileStrings.th;

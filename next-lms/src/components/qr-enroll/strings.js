// Copy for QR enrolment (Figma L6.1 285:1166, L6.2 285:1296, L6.3 285:1399).
// Thai only this round.

export const qrStrings = {
    th: {
        metaTitle: 'ลงทะเบียนผ่าน QR · GoSkillUp',
        viaQr: 'ลงทะเบียนผ่าน QR',
        free: 'เรียนฟรี ไม่มีค่าใช้จ่าย',
        freeShort: 'เรียนฟรี',
        certificate: 'ได้ใบประกาศเมื่อเรียนจบ',
        round: (name, start, end) => [name, start && end ? `${start} – ${end}` : start || end].filter(Boolean).join(' · '),
        asUser: (name) => `ลงทะเบียนในชื่อ ${name}`,
        confirm: 'ยืนยันลงทะเบียน',
        cancel: 'ยกเลิก',
        loginTitle: 'เข้าสู่ระบบเพื่อลงทะเบียนเรียน',
        login: 'เข้าสู่ระบบ',
        register: 'สมัครสมาชิกฟรี',
        expired: 'QR นี้ใช้ไม่ได้แล้ว',
        browse: 'ดูคอร์สทั้งหมด',
        error: 'โหลดข้อมูลคอร์สไม่สำเร็จ',
        retry: 'ลองใหม่',
        enrolFailed: 'ลงทะเบียนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
        pickRound: 'เลือกรอบเรียน',
        pickRoundFirst: 'เลือกรอบเรียนก่อนยืนยัน',
        noRoundOpen: 'ตอนนี้ยังไม่มีรอบที่เปิดรับสมัคร',
        roundState: { full: 'เต็มแล้ว', closed: 'ปิดรับสมัครแล้ว', notOpen: 'ยังไม่เปิดรับสมัคร' },
        seatsLeft: (n) => `เหลือ ${n.toLocaleString('th-TH')} ที่`,
        needsApproval: 'ต้องรออนุมัติ',
    },
};

export const q = qrStrings.th;

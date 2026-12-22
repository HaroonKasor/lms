// Thai fallback messages for apiFetch. A specific message from the backend
// always wins; these cover generic codes, network failure and unknown errors.
export const apiStrings = {
    unauthorized: 'เซสชันหมดอายุ เข้าสู่ระบบใหม่เพื่อทำต่อ',
    forbidden: 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ เข้าสู่ระบบใหม่ก็ไม่ช่วย ติดต่อผู้ดูแลระบบหากต้องใช้สิทธิ์นี้',
    notFound: 'ไม่พบข้อมูลที่ต้องการ อาจถูกลบหรือย้ายไปแล้ว',
    tooLarge: 'ไฟล์หรือข้อมูลใหญ่เกินกำหนด ลดขนาดแล้วลองใหม่',
    rateLimited: 'ทำรายการถี่เกินไป รอสักครู่แล้วลองใหม่',
    maintenance: 'ระบบกำลังปิดปรับปรุง ลองใหม่อีกครั้งภายหลัง',
    server: 'ระบบขัดข้อง ลองใหม่อีกครั้ง หากยังไม่ได้ให้ติดต่อผู้ดูแลระบบ',
    generic: 'ทำรายการไม่สำเร็จ ตรวจข้อมูลแล้วลองใหม่',
    network: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่',
    aborted: 'ยกเลิกคำขอแล้ว',
    crossOrigin: 'apiFetch ใช้ได้กับที่อยู่ในเว็บนี้เท่านั้น (ต้องขึ้นต้นด้วย /)',
};

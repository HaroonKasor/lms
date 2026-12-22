// Help centre copy (Figma B13.1 251:8010, B13.2 252:8126, B13.3 253:8238,
// B13.3b 253:8356). Thai only this round.

export const helpStrings = {
    metaTitle: 'ศูนย์ช่วยเหลือ · GoSkillUp',
    metaDescription: 'คำตอบเรื่องบัญชี การเรียน ใบประกาศ ผู้ช่วย AI และความเป็นส่วนตัวบน GoSkillUp',
    homeTitle: 'มีอะไรให้ช่วยไหม',
    searchLabel: 'ค้นหาคำถาม',
    searchPlaceholder: 'ค้นหาคำถาม เช่น ลืมรหัสผ่าน',
    searchPlaceholderShort: 'ค้นหาคำถาม',
    clearSearch: 'ล้างคำค้น',
    categories: 'หมวดหมู่',
    browseCategories: 'ดูตามหมวดหมู่',
    questionCount: (n) => `${n} คำถาม`,
    popular: 'คำถามยอดนิยม',
    back: 'ศูนย์ช่วยเหลือ',
    stillStuck: 'ยังหาคำตอบไม่เจอ',
    askAssistant: 'ถามผู้ช่วยการเรียน',
    contact: 'ติดต่อเรา',
    manual: 'คู่มือการใช้งาน (PDF)',
    resultsFound: (n, q) => `พบ ${n} คำตอบสำหรับ “${q}”`,
    resultsNone: (q) => `ไม่พบคำตอบสำหรับ “${q}”`,
    searching: 'กำลังค้นหา',
    queryTooShort: 'พิมพ์อย่างน้อย 2 ตัวอักษร',
    // States
    emptyCategories: 'ยังไม่มีหมวดหมู่ช่วยเหลือ',
    emptyPopular: 'ยังไม่มีคำถามยอดนิยม',
    emptyArticles: 'หมวดนี้ยังไม่มีคำถาม',
    loadFailed: 'โหลดศูนย์ช่วยเหลือไม่สำเร็จ',
    searchFailed: 'ค้นหาไม่สำเร็จ',
    rateLimited: 'เรียกดูบ่อยเกินไป รอสักครู่แล้วลองใหม่',
    categoryNotFound: 'ไม่พบหมวดหมู่นี้',
    retry: 'ลองใหม่',
    loading: 'กำลังโหลด',
};

/** Contact topic for a help category's "ติดต่อเรา" (ids from GET /api/contact/topics). */
export const CONTACT_TOPIC_BY_CATEGORY = {
    certificates: 'certificate',
    certificate: 'certificate',
    technical: 'technical',
    privacy: 'pdpa',
};

export function contactHrefFor(categorySlug) {
    const topic = CONTACT_TOPIC_BY_CATEGORY[categorySlug];
    return topic ? `/contact?topic=${topic}` : '/contact';
}

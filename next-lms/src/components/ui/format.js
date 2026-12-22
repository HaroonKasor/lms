// Thai display helpers shared by the primitives. Stored values stay ISO;
// these only turn them into text for people.

export const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

export const THAI_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

/** Sunday first, as in the Figma calendar (อา จ อ พ พฤ ศ ส). */
export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
export const THAI_WEEKDAYS = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];

/** Buddhist-era year for display only. */
export const toBuddhistYear = (year) => year + 543;

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date → "YYYY-MM-DD" (no time zone shift). */
export function toIsoDate(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "YYYY-MM-DD" → local Date at midnight, or null when invalid. */
export function parseIsoDate(value) {
    if (typeof value !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return null;
    const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return date.getMonth() === Number(m[2]) - 1 ? date : null;
}

/** "2026-11-02" or Date → "2 พ.ย. 2569". */
export function formatThaiDate(value, { long = false } = {}) {
    const date = value instanceof Date ? value : parseIsoDate(value) || (value ? new Date(value) : null);
    if (!date || Number.isNaN(date.getTime())) return '';
    const month = long ? THAI_MONTHS[date.getMonth()] : THAI_MONTHS_SHORT[date.getMonth()];
    return `${date.getDate()} ${month} ${toBuddhistYear(date.getFullYear())}`;
}

/** 108 → "1 ชม. 48 น.", 42 → "42 น.". */
export function formatMinutes(minutes) {
    const total = Math.round(Number(minutes) || 0);
    if (total <= 0) return '';
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h && m) return `${h} ชม. ${m} น.`;
    if (h) return `${h} ชม.`;
    return `${m} น.`;
}

export const formatNumber = (n) => Number(n || 0).toLocaleString('th-TH');

/** 1536 → "1.5 KB". */
export function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = n / 1024;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i += 1;
    }
    return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

/** Course level enum from the API → Thai label. */
export const LEVEL_LABELS = {
    all: 'ทุกระดับ',
    beginner: 'เริ่มต้น',
    intermediate: 'ปานกลาง',
    advanced: 'ขั้นสูง',
};

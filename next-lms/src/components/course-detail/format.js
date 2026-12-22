// Date and duration text for the course detail page. Dates are shown in the
// Bangkok calendar with a Buddhist-era year ("8 พ.ย. 2569"), computed the same
// way on the server and in the browser so hydration never disagrees.

import { THAI_MONTHS_SHORT, formatMinutes } from '@/components/ui/format';

const TIME_ZONE = 'Asia/Bangkok';
const partsFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
});

/** ISO string / Date → { y, m (0-11), d } in Bangkok, or null. */
export function bangkokParts(value) {
    if (value === null || value === undefined || value === '') return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const out = {};
    for (const part of partsFormatter.formatToParts(date)) {
        if (part.type === 'year') out.y = Number(part.value);
        if (part.type === 'month') out.m = Number(part.value) - 1;
        if (part.type === 'day') out.d = Number(part.value);
    }
    return Number.isInteger(out.y) && Number.isInteger(out.m) && Number.isInteger(out.d) ? out : null;
}

const be = (y) => y + 543;

/** "2026-11-08T…" → "8 พ.ย. 2569". Empty string when the value is not a date. */
export function thaiDate(value) {
    const p = bangkokParts(value);
    return p ? `${p.d} ${THAI_MONTHS_SHORT[p.m]} ${be(p.y)}` : '';
}

/**
 * Compact range as drawn in Figma: "10–30 พ.ย. 2569", "28 พ.ย. – 3 ธ.ค. 2569",
 * "28 ธ.ค. 2569 – 3 ม.ค. 2570". Open ends give "ตั้งแต่ …" / "ถึง …".
 */
export function thaiRange(start, end) {
    const a = bangkokParts(start);
    const b = bangkokParts(end);
    if (a && b) {
        if (a.y === b.y && a.m === b.m) {
            return a.d === b.d ? thaiDate(start) : `${a.d}–${b.d} ${THAI_MONTHS_SHORT[a.m]} ${be(a.y)}`;
        }
        if (a.y === b.y) return `${a.d} ${THAI_MONTHS_SHORT[a.m]} – ${b.d} ${THAI_MONTHS_SHORT[b.m]} ${be(b.y)}`;
        return `${thaiDate(start)} – ${thaiDate(end)}`;
    }
    if (a) return `ตั้งแต่ ${thaiDate(start)}`;
    if (b) return `ถึง ${thaiDate(end)}`;
    return '';
}

/** 108 → "1 ชม. 48 น." (shared format), '' when unknown. */
export const duration = (minutes) => formatMinutes(minutes);

/** Two-digit lesson number as drawn in the curriculum ("01"). */
export const lessonNumber = (index) => String(index + 1).padStart(2, '0');

/** Plain text from Markdown-ish text, for <meta> descriptions and JSON-LD. */
export function plainText(value, max = 160) {
    const text = String(value || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]*>/g, ' ')
        .replace(/[#>*_`~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (text.length <= max) return text;
    return `${text.slice(0, max - 1).trimEnd()}…`;
}

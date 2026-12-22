// Date text for the learner pages. Every value is read in Thai time
// (Asia/Bangkok) on both the server and the browser, so the server render
// and hydration always print the same day and time. `now` is passed down
// from the server render for the same reason.
import { THAI_MONTHS_SHORT } from '@/components/ui/format';

const TZ = 'Asia/Bangkok';
const DAY_MS = 86400000;

const partsFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});

function toDate(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** { y, m, d, hh, mm } in Thai time, or null. */
export function bangkokParts(value) {
    const date = toDate(value);
    if (!date) return null;
    const out = {};
    for (const part of partsFormat.formatToParts(date)) out[part.type] = part.value;
    return { y: Number(out.year), m: Number(out.month), d: Number(out.day), hh: out.hour, mm: out.minute };
}

/** "2026-12-15T…" → "15 ธ.ค. 2569". */
export function thaiDate(value) {
    const p = bangkokParts(value);
    return p ? `${p.d} ${THAI_MONTHS_SHORT[p.m - 1]} ${p.y + 543}` : '';
}

/** Same year: "10 พ.ย. – 15 ธ.ค. 2569"; otherwise both dates in full. One side missing: that side only. */
export function thaiRange(start, end) {
    const a = bangkokParts(start);
    const b = bangkokParts(end);
    if (a && b) {
        if (a.y === b.y) return `${a.d} ${THAI_MONTHS_SHORT[a.m - 1]} – ${thaiDate(end)}`;
        return `${thaiDate(start)} – ${thaiDate(end)}`;
    }
    return thaiDate(start) || thaiDate(end);
}

/** Calendar day number in Thai time (for whole-day differences). */
export function dayNumber(value) {
    const p = bangkokParts(value);
    return p ? Math.floor(Date.UTC(p.y, p.m - 1, p.d) / DAY_MS) : null;
}

/** Whole calendar days from `now` until `value` (negative when past), or null. */
export function daysUntil(value, now) {
    const a = dayNumber(value);
    const b = dayNumber(now);
    return a === null || b === null ? null : a - b;
}

/** "วันนี้ 09:42" / "เมื่อวาน" / "3 วันที่แล้ว" / "1 สัปดาห์ที่แล้ว" / "2 ต.ค. 2569". */
export function relativeDay(value, now) {
    const days = daysUntil(now, value);
    if (days === null) return '';
    if (days <= 0) {
        const p = bangkokParts(value);
        return `วันนี้ ${p.hh}:${p.mm}`;
    }
    if (days === 1) return 'เมื่อวาน';
    if (days < 7) return `${days} วันที่แล้ว`;
    if (days < 30) return `${Math.floor(days / 7)} สัปดาห์ที่แล้ว`;
    return thaiDate(value);
}

/** Epoch ms, or 0 for a missing / bad value (for sorting). */
export function timeOf(value) {
    const date = toDate(value);
    return date ? date.getTime() : 0;
}

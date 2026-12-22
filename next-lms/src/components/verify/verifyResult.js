// Pure helpers for the verify page (unit-tested).
import { formatThaiDate } from '@/components/ui/format';
import { verifyStrings as s } from './strings';

export const MAX_CODE = 128;

export function normaliseCode(value) {
    return String(value ?? '').trim().slice(0, MAX_CODE);
}

/** 2.0833 h → "2 ชม. 05 นาที" (Figma B5.6); whole hours → "3 ชม."; under an hour → "40 นาที". */
export function formatStudyTime(hours) {
    const total = Math.round(Number(hours) * 60);
    if (!Number.isFinite(total) || total <= 0) return '';
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (!h) return `${m} นาที`;
    return m ? `${h} ชม. ${String(m).padStart(2, '0')} นาที` : `${h} ชม.`;
}

/**
 * Map a GET /api/certificates/verify/[code] result to what the page shows.
 * Revoked certificates never show the holder name (it may belong to a purged account).
 */
export function toView(result, code) {
    if (result.status === 429) {
        const minutes = result.retryAfter ? Math.max(1, Math.ceil(result.retryAfter / 60)) : null;
        return { kind: 'rateLimited', wait: minutes ? s.minutesWait(minutes) : s.moment };
    }
    if (result.status === 404) return { kind: 'notFound' };
    if (!result.ok || !result.data) return { kind: 'error' };
    const d = result.data;
    if (d.status !== 'valid') return { kind: 'revoked', code };
    const rows = [
        { label: s.rows.holder, value: String(d.holderName || '') },
        { label: d.type === 'path' ? s.rows.path : s.rows.course, value: String(d.title || '') },
        { label: s.rows.issuedAt, value: formatThaiDate(d.issuedAt) },
        { label: s.rows.hours, value: formatStudyTime(d.hours) },
        { label: s.rows.number, value: code, mono: true },
        { label: s.rows.issuer, value: s.issuer },
    ].filter((row) => row.value);
    return { kind: 'valid', rows };
}

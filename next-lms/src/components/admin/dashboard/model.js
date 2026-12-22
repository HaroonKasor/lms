// Pure helpers for the admin / instructor home (unit tested, no React).

import { THAI_MONTHS_SHORT } from '@/components/ui/format';
import { d } from './strings';

export const RANGES = ['7d', '30d', '90d'];
export const DEFAULT_RANGE = '30d';

/** `?range=` → a known range, anything else → 30 days (never echoed back raw). */
export function parseRange(raw) {
    const value = Array.isArray(raw) ? raw[0] : raw;
    return RANGES.includes(value) ? value : DEFAULT_RANGE;
}

export const num = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};

/** "2026-11-14" → "14 พ.ย." on the first point and the first of a month, else "14". */
export function tickLabel(iso, index) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    const day = Number(m[3]);
    return index === 0 || day === 1 ? `${day} ${THAI_MONTHS_SHORT[Number(m[2]) - 1]}` : String(day);
}

/** API trend → chart rows; anything malformed is dropped, counts are numbers. */
export function trendPoints(trend) {
    return (Array.isArray(trend) ? trend : [])
        .filter((row) => row && /^\d{4}-\d{2}-\d{2}$/.test(String(row.date)))
        .map((row) => ({ date: row.date, enrolments: num(row.enrolments), completions: num(row.completions) }));
}

export function trendTotals(points) {
    return points.reduce((sum, row) => ({ enrolments: sum.enrolments + row.enrolments, completions: sum.completions + row.completions }), { enrolments: 0, completions: 0 });
}

/** Top courses with a bar width (share of the busiest course), max `limit`. */
export function topCourseRows(list, limit = 5) {
    const rows = (Array.isArray(list) ? list : []).filter((row) => row && row.title).slice(0, limit);
    const max = Math.max(1, ...rows.map((row) => num(row.enrolments)));
    return rows.map((row) => ({
        id: num(row.courseId),
        title: String(row.title),
        enrolments: num(row.enrolments),
        completions: num(row.completions),
        share: Math.round((num(row.enrolments) / max) * 100),
    }));
}

/** "5 นาที" · "2 ชม." · "3 วัน" since `iso`. */
export function agoText(iso, now = new Date()) {
    const at = iso ? new Date(iso).getTime() : Number.NaN;
    if (Number.isNaN(at)) return '';
    const minutes = Math.max(0, Math.floor((now.getTime() - at) / 60_000));
    if (minutes < 1) return d.justNow;
    if (minutes < 60) return d.minutesAgo(minutes);
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return d.hoursAgo(hours);
    return d.daysAgo(Math.floor(hours / 24));
}

/**
 * Audit row → one Thai line: "<actor> <action> <entity>". Only the action,
 * entity and actor username are used; details (which may hold e-mails) are not.
 */
export function activityLine(row) {
    const action = d.action[String(row?.action || '').toUpperCase()] || d.actionOther;
    const entity = d.entity[String(row?.entity || '').toUpperCase()] || d.itemOther;
    const actor = String(row?.actorUsername || '').trim() || d.someone;
    return `${actor} ${action}${entity}`;
}

export function activityRows(items, limit = 5) {
    return (Array.isArray(items) ? items : []).slice(0, limit).map((row) => ({
        id: num(row.id),
        entity: String(row.entity || '').toUpperCase(),
        text: activityLine(row),
        at: row.createdAt || null,
    }));
}

/** Failed transcript jobs with the media title when we know it. */
export function failedTranscripts(jobs, titles = new Map()) {
    return (Array.isArray(jobs) ? jobs : [])
        .filter((job) => String(job?.status || '').toUpperCase() === 'FAILED')
        .map((job) => ({
            id: num(job.id),
            title: titles.get(num(job.mediaItemId)) || d.transcriptUnknown(num(job.mediaItemId)),
            reason: String(job.lastError || '').trim() || d.transcriptNoReason,
        }));
}

/** Instructor table: their courses joined with the dashboard top-course counts. */
export function myCourseRows(courses, top) {
    const counts = new Map((Array.isArray(top) ? top : []).map((row) => [num(row.courseId), row]));
    return (Array.isArray(courses) ? courses : []).map((course) => {
        const row = counts.get(num(course.id));
        const enrolments = num(row?.enrolments);
        const completions = num(row?.completions);
        return {
            id: num(course.id),
            title: String(course.title || ''),
            course,
            enrolments,
            completions,
            rate: enrolments ? Math.round((completions / enrolments) * 100) : 0,
        };
    });
}

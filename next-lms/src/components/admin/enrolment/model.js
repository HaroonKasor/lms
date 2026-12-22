// Pure helpers for the enrolment pages: legacy enrolment statuses, CSV
// parsing for batch enrolment, and safe CSV export (ui-design-rules §9).

import { e } from './strings';

export const LEGACY_META = {
    PENDING: { tone: 'warning' },
    APPROVED: { tone: 'success' },
    LEARNING: { tone: 'info' },
    COMPLETED: { tone: 'success' },
    FAILED: { tone: 'danger' },
    CANCELLED: { tone: 'neutral' },
    REJECTED: { tone: 'danger' },
    SUSPENDED: { tone: 'warning' },
};

/** Which action applies to an enrolment row (mirrors enrollmentTransition and CANCELLABLE_STATUSES). */
export const ENROL_APPLIES = {
    approve: (row) => row.status === 'PENDING',
    reject: (row) => row.status === 'PENDING',
    cancel: (row) => ['PENDING', 'APPROVED', 'LEARNING'].includes(row.status),
};

/** Why a selected row is left out of a bulk action (shown per row in the confirm dialog). */
export function skipReason(kind, row) {
    return `${e.status[row.status] || row.status} · ${e.skipWhy[kind] || ''}`;
}

/** Rows a bulk action applies to, and the rest with their reasons. */
export function splitForAction(kind, rows = []) {
    const applies = ENROL_APPLIES[kind] || (() => false);
    const eligible = rows.filter(applies);
    const skipped = rows.filter((row) => !applies(row)).map((row) => ({ ...row, why: skipReason(kind, row) }));
    return { eligible, skipped };
}

/** URL ⇄ filters for the enrolment work table (the course is chosen explicitly, never defaulted). */
const STATUS_KEYS = ['PENDING', 'APPROVED', 'LEARNING', 'COMPLETED', 'FAILED', 'SUSPENDED', 'REJECTED', 'CANCELLED'];
export function parseEnrolQuery(params) {
    const id = (value) => (/^\d{1,12}$/.test(String(value || '')) ? String(value) : '');
    const page = Number(params.get('page'));
    return {
        course: id(params.get('course')),
        round: id(params.get('round')),
        status: STATUS_KEYS.includes(params.get('status')) ? params.get('status') : '',
        q: String(params.get('q') || '').slice(0, 100),
        onlyRequests: params.get('requests') === '1',
        page: Number.isInteger(page) && page > 0 ? page : 1,
    };
}
export function enrolQueryString({ course, round, status, q, onlyRequests, page }) {
    const p = new URLSearchParams();
    if (course) p.set('course', course);
    if (round) p.set('round', round);
    if (status) p.set('status', status);
    if (q && q.trim()) p.set('q', q.trim());
    if (onlyRequests) p.set('requests', '1');
    if (page > 1) p.set('page', String(page));
    const text = p.toString();
    return text ? `?${text}` : '';
}

/** GET /api/enrollments?scope=all&raw=1 row → table row (display fields only; F15: no username / email). */
export function toEnrolRow(item, roundName) {
    return {
        id: String(item.id),
        userId: item.userId ?? item.learner?.userId ?? null,
        name: item.learner?.fullName || [item.learner?.firstName, item.learner?.lastName].filter(Boolean).join(' ') || `#${item.userId ?? ''}`,
        roundId: item.cohort_id != null ? String(item.cohort_id) : '',
        roundName: item.cohort_id != null ? roundName(String(item.cohort_id)) : '',
        status: String(item.status || '').toUpperCase(),
        enrolledAt: item.enrolledAt || null,
        reason: typeof item.statusReason === 'string' ? item.statusReason : '',
    };
}

// Work-table status filter → the database status the API filters on (approved
// and learning are the enrolled / in_progress rows, failed is dropped).
const SERVER_STATUS = { PENDING: 'pending', APPROVED: 'enrolled', LEARNING: 'in_progress', COMPLETED: 'completed', FAILED: 'dropped', SUSPENDED: 'suspended', REJECTED: 'rejected', CANCELLED: 'cancelled' };

/** Filters → GET /api/enrollments?scope=all query (the request-only checkbox means pending). */
export function enrolServerFilters({ round = '', status = '', onlyRequests = false, q = '' } = {}) {
    return { roundId: round, status: onlyRequests ? 'pending' : SERVER_STATUS[status] || '', q };
}

/**
 * PATCH /api/admin/enrollments/status skipped:[{id, from, reason}] → one line per person
 * ("name · the server's reason"), at most `max` of them, then "and N more".
 */
export function skippedSummary(skipped, nameOf, max = 3) {
    const list = Array.isArray(skipped) ? skipped : [];
    const lines = list.slice(0, max).map((item) => `${nameOf(String(item.id)) || `#${item.id}`} · ${e.skipCode[item.reason] || e.skipCode.UNKNOWN}`);
    if (list.length > max) lines.push(e.skipMore(list.length - max));
    return lines.join(' · ');
}

// ── CSV ─────────────────────────────────────────────────────────────

export const BATCH_MAX_ROWS = 500;
export const BATCH_MAX_BYTES = 1024 * 1024;
const USERNAME = /^[\p{L}\p{N}._@+-]{1,100}$/u;

/** One CSV line → fields (RFC 4180 quotes). */
function splitLine(line) {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') {
                cur += '"';
                i += 1;
            } else if (ch === '"') quoted = false;
            else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') {
            out.push(cur);
            cur = '';
        } else cur += ch;
    }
    out.push(cur);
    return out;
}

/**
 * CSV text → rows of { rowNo, username, result: 'ok'|'duplicate'|'empty'|'invalid', note }.
 * The username is the first column; a first row whose first cell is
 * "username" / "ชื่อผู้ใช้" is a header. rowNo counts file lines (header = 1).
 */
export function parseBatchCsv(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\n|\r/);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    let start = 0;
    const firstCell = splitLine(lines[0] || '')[0]?.trim().toLowerCase();
    if (firstCell === 'username' || firstCell === 'ชื่อผู้ใช้') start = 1;
    const seen = new Map();
    const rows = [];
    for (let i = start; i < lines.length; i += 1) {
        const rowNo = i + 1;
        const username = (splitLine(lines[i])[0] || '').trim();
        if (!username) rows.push({ rowNo, username, result: 'empty', note: e.noteEmpty });
        else if (!USERNAME.test(username)) rows.push({ rowNo, username, result: 'invalid', note: e.noteInvalid });
        else if (seen.has(username.toLowerCase())) rows.push({ rowNo, username, result: 'duplicate', note: e.noteDuplicate(seen.get(username.toLowerCase())) });
        else {
            seen.set(username.toLowerCase(), rowNo);
            rows.push({ rowNo, username, result: 'ok', note: '' });
        }
    }
    return rows;
}

/** A spreadsheet must never run a cell as a formula (= + - @ tab CR → prefix '). */
export function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows) {
    return `﻿${rows.map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Thai reason for one failed enrolment request. */
export function enrolFailure(res) {
    const code = res?.error?.code;
    if (code && e.code[code]) return e.code[code];
    if (res?.status === 404) return e.code.NOT_FOUND;
    if (res?.status === 403) return e.code.FORBIDDEN;
    return res?.status >= 500 || res?.status === 0 ? res.error?.message || e.failed : e.failed;
}

/**
 * File rows + the dry-run answer → rows where anyone the round would refuse
 * becomes 'blocked' with the Thai reason; 'pending' shows that approval is needed.
 */
export function mergeDryRun(rows, results) {
    const byKey = new Map(results.map((row) => [row.key, row]));
    return rows.map((row) => {
        if (row.result !== 'ok') return row;
        const hit = byKey.get(row.username);
        if (!hit) return row;
        if (hit.result === 'error') return { ...row, result: 'blocked', note: batchRowFailure(hit) };
        return hit.result === 'pending' ? { ...row, note: e.notePending } : row;
    });
}

/** One row of the round batch API ({ result: 'error', code }) → Thai reason. */
export function batchRowFailure(row) {
    return (row?.code && e.code[row.code]) || e.failed;
}

export function downloadText(fileName, text, type = 'text/csv;charset=utf-8') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

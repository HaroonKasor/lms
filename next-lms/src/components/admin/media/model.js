// Pure helpers for media admin: time formats, YouTube ids, transcript
// segment checks (mirrors validateSegments), ordering, and API code → Thai.

import { m } from './strings';
import { isUploadedImageUrl } from '@/lib/media/validators';

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** Same rules as the API's parseYouTubeId: a raw 11-char id or a youtu.be / youtube.com URL. */
export function parseYouTubeId(value) {
    const raw = String(value || '').trim();
    if (YOUTUBE_ID.test(raw)) return raw;
    let url;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
    if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
        id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)?.[1] || '';
    }
    return YOUTUBE_ID.test(id) ? id : null;
}

/** Real thumbnail: the stored one, else YouTube's own still; MP4 without one has none. */
export function thumbnailOf(item) {
    const path = item?.thumbnailPath;
    if (isUploadedImageUrl(path)) return path;
    if (item?.type === 'YOUTUBE' && YOUTUBE_ID.test(String(item.youtubeId || ''))) return `https://i.ytimg.com/vi/${item.youtubeId}/mqdefault.jpg`;
    return null;
}

const pad = (n) => String(n).padStart(2, '0');

/** 522 → "08:42", 3867 → "1:04:27". */
export function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const mm = Math.floor((total % 3600) / 60);
    const ss = total % 60;
    return h ? `${h}:${pad(mm)}:${pad(ss)}` : `${pad(mm)}:${pad(ss)}`;
}

/** Segment times keep tenths: 12.5 → "00:12.5". */
export function formatTimestamp(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    const whole = Math.floor(value);
    const frac = Math.round((value - whole) * 10);
    const base = formatDuration(whole);
    return frac ? `${base}.${frac}` : base;
}

/** "08:42", "1:04:27", "75", "00:12.5" → seconds, or null. */
export function parseTimestamp(text) {
    const value = String(text ?? '').trim();
    if (!value) return null;
    const match = /^(?:(\d+):)?(?:(\d{1,3}):)?(\d{1,2}(?:\.\d)?)$/.exec(value);
    if (!match) return /^\d+(\.\d)?$/.test(value) ? Number(value) : null;
    const parts = value.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length > 1 && parts.slice(1).some((n) => n >= 60)) return null;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/**
 * Transcript rows (text times) → { errors: {index: {start?, end?, text?}}, segments }.
 * Rules match validateSegments: start < end, start ≥ previous end, text 1–500.
 */
export function validateSegmentRows(rows) {
    const errors = {};
    const segments = [];
    let previousEnd = -1;
    rows.forEach((row, index) => {
        const start = parseTimestamp(row.start);
        const end = parseTimestamp(row.end);
        const text = String(row.text || '').trim();
        const e = {};
        if (start === null) e.start = m.edErr.time;
        if (end === null) e.end = m.edErr.time;
        if (start !== null && end !== null && start >= end) e.end = m.edErr.order;
        if (start !== null && start < previousEnd) e.start = m.edErr.overlap;
        if (!text || text.length > 500) e.text = m.edErr.text;
        if (Object.keys(e).length) errors[index] = e;
        if (end !== null) previousEnd = Math.max(previousEnd, end);
        segments.push({ start, end, text });
    });
    return { errors, segments };
}

export const segmentsToRows = (segments = []) => segments.map((s, i) => ({ key: `s${i}`, start: formatTimestamp(s.start), end: formatTimestamp(s.end), text: String(s.text || '') }));

/** Count and replace (case-sensitive, literal) across all rows. */
export function countMatches(rows, find) {
    if (!find) return 0;
    return rows.reduce((n, row) => n + row.text.split(find).length - 1, 0);
}
export function replaceAll(rows, find, replacement) {
    if (!find) return rows;
    return rows.map((row) => ({ ...row, text: row.text.split(find).join(replacement) }));
}
/** Replace the first match at or after (rowIndex, offset); returns { rows, at } or null. */
export function replaceNext(rows, find, replacement, from = 0) {
    if (!find) return null;
    for (let k = 0; k < rows.length; k += 1) {
        const i = (from + k) % rows.length;
        const pos = rows[i].text.indexOf(find);
        if (pos !== -1) {
            const next = rows.map((row, j) => (j === i ? { ...row, text: row.text.slice(0, pos) + replacement + row.text.slice(pos + find.length) } : row));
            return { rows: next, at: i };
        }
    }
    return null;
}

/** Move an element of a list up (-1) or down (+1). */
export function move(list, index, delta) {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
}

/** API error → Thai text (never the provider's internals). */
export function mediaErrorText(res, fallback = m.failed) {
    const code = res?.error?.code;
    if (code && m.code[code]) return m.code[code];
    if (res?.status === 0 || res?.status >= 500 || res?.status === 401 || res?.status === 403) return res.error?.message || fallback;
    return fallback;
}

/** "1 พ.ย. 69 – 31 ม.ค. 70" or "ไม่จำกัด". */
export function windowText(from, until, short) {
    if (!from && !until) return m.unlimited;
    return [from ? short(from) : '', until ? short(until) : ''].filter(Boolean).join(' – ');
}

// ---- Media item form -------------------------------------------------------

export const TITLE_MAX = 120;
export const MP4_MAX_BYTES = 1024 * 1024 * 1024; // MEDIA_MAX_UPLOAD_MB default; the server checks again

const pad2 = (n) => String(n).padStart(2, '0');
/** ISO instant → local "YYYY-MM-DD" (DateRangePicker value). */
export function isoDay(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
/** Local "YYYY-MM-DD" → ISO instant (start of day, or end of day for an end date). */
export function dayInstant(day, { endOfDay = false } = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null;
    const [y, mo, d] = day.split('-').map(Number);
    return (endOfDay ? new Date(y, mo - 1, d, 23, 59, 59) : new Date(y, mo - 1, d)).toISOString();
}

export function emptyMediaForm() {
    return { type: 'YOUTUBE', youtube: '', title: '', description: '', tags: [], categoryId: '', from: null, to: null, unlimited: true, active: true, duration: '' };
}

export function formFromItem(item) {
    const from = isoDay(item.availableFrom);
    const to = isoDay(item.availableUntil);
    return {
        type: item.type === 'MP4' ? 'MP4' : 'YOUTUBE',
        youtube: item.youtubeId || '',
        title: item.title || '',
        description: item.description || '',
        tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === 'string') : [],
        categoryId: item.categoryId == null ? '' : String(item.categoryId),
        from,
        to,
        unlimited: !from && !to,
        active: item.active !== false,
        duration: item.durationSec ? formatDuration(item.durationSec) : '',
    };
}

/** → { field: message }. `file` is the picked MP4 (create only). */
export function validateMediaForm(form, { isNew = false, file = null } = {}) {
    const errors = {};
    const title = form.title.trim();
    if (!title) errors.title = m.err.title;
    else if (title.length > TITLE_MAX) errors.title = m.err.titleLong;
    if (isNew && form.type === 'YOUTUBE' && !parseYouTubeId(form.youtube)) errors.youtube = m.err.youtube;
    if (isNew && form.type === 'MP4' && !file) errors.file = m.err.file;
    if (form.duration.trim()) {
        const seconds = parseTimestamp(form.duration);
        if (seconds === null || !Number.isInteger(seconds) || seconds <= 0 || seconds > 86400) errors.duration = m.err.duration;
    }
    if (!form.unlimited && form.from && form.to && form.from > form.to) errors.window = m.err.dateOrder;
    return errors;
}

/**
 * Body shared by POST (YouTube) and PUT. The category is always sent: the PUT
 * turns a missing categoryId into null, so an instructor (who cannot list
 * categories) sends back the one the item already has. Dates are only sent
 * when set (the API cannot clear them).
 */
export function mediaPayload(form) {
    const body = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        tags: form.tags,
        active: form.active,
    };
    body.categoryId = form.categoryId ? Number(form.categoryId) : null;
    if (!form.unlimited) {
        if (form.from) body.availableFrom = dayInstant(form.from);
        if (form.to) body.availableUntil = dayInstant(form.to, { endOfDay: true });
    }
    const seconds = form.duration.trim() ? parseTimestamp(form.duration) : null;
    if (seconds) body.durationSec = Math.round(seconds);
    return body;
}

/** API field error → { key, message } for the form, or null. */
export function mediaFieldError(error) {
    const code = error?.code;
    if (code === 'INVALID_TITLE') return { key: 'title', message: m.err.title };
    if (code === 'INVALID_YOUTUBE_ID') return { key: 'youtube', message: m.err.youtube };
    if (code === 'INVALID_TAGS') return { key: 'tags', message: m.code.INVALID_TAGS };
    if (code === 'INVALID_MP4' || code === 'INVALID_UPLOAD' || code === 'UPLOAD_TOO_LARGE') return { key: 'file', message: m.code[code] };
    return null;
}

// ---- Media course form -----------------------------------------------------

export function emptyCourseForm() {
    return { title: '', categoryId: '', description: '', isPublic: false, from: null, to: null, unlimited: true, seekPolicy: 'NO_SKIP_UNWATCHED', completionMode: 'ALL_ITEMS', completionPercent: '80' };
}

export function formFromMediaCourse(course) {
    const from = isoDay(course.learningStart);
    const to = isoDay(course.learningEnd);
    return {
        title: course.title || '',
        categoryId: course.categoryId == null ? '' : String(course.categoryId),
        description: course.description || '',
        isPublic: Boolean(course.isPublic),
        from,
        to,
        unlimited: !from && !to,
        seekPolicy: course.seekPolicy === 'FREE' ? 'FREE' : 'NO_SKIP_UNWATCHED',
        completionMode: course.completionMode === 'PERCENT' ? 'PERCENT' : 'ALL_ITEMS',
        completionPercent: course.completionPercent ? String(course.completionPercent) : '80',
    };
}

export function validateCourseForm(form) {
    const errors = {};
    const title = form.title.trim();
    if (!title || title.length > TITLE_MAX) errors.title = m.mcErr.title;
    if (form.completionMode === 'PERCENT') {
        const n = Number(form.completionPercent);
        if (!/^\d{1,3}$/.test(form.completionPercent) || n < 1 || n > 100) errors.completionPercent = m.mcErr.percent;
    }
    if (!form.unlimited && form.from && form.to && form.from > form.to) errors.window = m.mcErr.dateOrder;
    return errors;
}

/** Full body for POST / PUT (the PUT replaces every field it knows). */
export function courseBody(form, { withCategory = true, categoryId = null } = {}) {
    const body = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        isPublic: form.isPublic,
        seekPolicy: form.seekPolicy,
        completionMode: form.completionMode,
        completionPercent: form.completionMode === 'PERCENT' ? Number(form.completionPercent) : null,
        learningStart: !form.unlimited && form.from ? dayInstant(form.from) : null,
        learningEnd: !form.unlimited && form.to ? dayInstant(form.to, { endOfDay: true }) : null,
    };
    // An instructor cannot list categories; keep whatever the course already has.
    body.categoryId = withCategory ? (form.categoryId ? Number(form.categoryId) : null) : categoryId;
    return body;
}

/** The PUT body rebuilt from a list row, with one field changed (public toggle). */
export function courseBodyFromRow(row, patch = {}) {
    return {
        title: row.title,
        description: row.description ?? null,
        isPublic: Boolean(row.isPublic),
        seekPolicy: row.seekPolicy,
        completionMode: row.completionMode,
        completionPercent: row.completionPercent ?? null,
        learningStart: row.learningStart ?? null,
        learningEnd: row.learningEnd ?? null,
        categoryId: row.categoryId ?? null,
        ...patch,
    };
}

export const totalSeconds = (items) => items.reduce((sum, item) => sum + (Number(item.durationSec) || 0), 0);

/** Bound course status → 'published' | 'draft' | 'unbound'. */
export function bindingStatus(course) {
    if (!course) return 'unbound';
    return course.publishStatus === 'published' || course.authoringStatus === 'active' ? 'published' : 'draft';
}

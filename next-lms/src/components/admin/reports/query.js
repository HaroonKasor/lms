// URL ⇄ report query for /api/admin/reports/* pages. Unknown or malformed
// values fall back to "all" (never echoed back raw), matching what the API
// accepts (phase5-reports.md: positive ids, YYYY-MM-DD dates, field:dir sort).

const ID = /^\d{1,12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SORT = /^[a-zA-Z][a-zA-Z0-9]*:(asc|desc)$/;
const STATUS = /^[a-z_]{1,30}$/;

const first = (v) => (Array.isArray(v) ? v[0] : v);

export function parseReportQuery(raw = {}) {
    const get = (key) => String(first(typeof raw.get === 'function' ? raw.get(key) : raw[key]) ?? '').trim();
    const page = Math.max(1, Math.min(100_000, Number.parseInt(get('page'), 10) || 1));
    const dateFrom = DAY.test(get('dateFrom')) ? get('dateFrom') : '';
    let dateTo = DAY.test(get('dateTo')) ? get('dateTo') : '';
    if (dateFrom && dateTo && dateFrom > dateTo) dateTo = '';
    return {
        q: get('q').slice(0, 120),
        courseId: ID.test(get('courseId')) ? get('courseId') : '',
        groupId: ID.test(get('groupId')) ? get('groupId') : '',
        status: STATUS.test(get('status')) ? get('status') : '',
        dateFrom,
        dateTo,
        sort: SORT.test(get('sort')) ? get('sort') : '',
        page,
    };
}

/** Query → API / URL params (empty values are dropped by qs()). */
export function reportParams(query) {
    return {
        q: query.q,
        courseId: query.courseId,
        groupId: query.groupId,
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        sort: query.sort,
        page: query.page > 1 ? query.page : '',
    };
}

// Admin log / AI page queries (server-safe: the pages parse searchParams).
const CODE = /^[A-Z_]{1,40}$/;
export const CHOICES = ['all', 'essential', 'custom'];
export const SOURCES = ['banner_accept_all', 'banner_reject', 'settings_accept_all', 'settings_reject', 'settings_save'];
const pageOf = (get) => Math.max(1, Math.min(100_000, Number.parseInt(get('page'), 10) || 1));

export function parseAuditQuery(raw = {}) {
    const get = (key) => String(first(typeof raw.get === 'function' ? raw.get(key) : raw[key]) ?? '').trim();
    return {
        q: get('q').slice(0, 120),
        action: CODE.test(get('action')) ? get('action') : '',
        entity: CODE.test(get('entity')) ? get('entity') : '',
        page: pageOf(get),
    };
}

export function parseConsentQuery(raw = {}) {
    const get = (key) => String(first(typeof raw.get === 'function' ? raw.get(key) : raw[key]) ?? '').trim();
    return {
        q: get('q').slice(0, 120),
        choice: CHOICES.includes(get('choice')) ? get('choice') : '',
        source: SOURCES.includes(get('source')) ? get('source') : '',
        dateFrom: DAY.test(get('dateFrom')) ? get('dateFrom') : '',
        dateTo: DAY.test(get('dateTo')) ? get('dateTo') : '',
        page: pageOf(get),
    };
}

export function parseFeedbackQuery(raw = {}) {
    const get = (key) => String(first(typeof raw.get === 'function' ? raw.get(key) : raw[key]) ?? '').trim();
    return {
        q: get('q').slice(0, 120),
        rating: ['up', 'down'].includes(get('rating')) ? get('rating') : '',
        course: get('course').slice(0, 180),
        dateFrom: DAY.test(get('dateFrom')) ? get('dateFrom') : '',
        dateTo: DAY.test(get('dateTo')) ? get('dateTo') : '',
        page: pageOf(get),
    };
}

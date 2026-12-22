// Pure helpers for the shelf and the reader (unit-tested).

export const FILTERS = ['all', 'reading', 'unread', 'finished'];
export const SORTS = ['recent', 'title', 'added'];
export const ZOOMS = [0.75, 1, 1.25, 1.5, 2];
export const FIT = 'fit';

// Figma L7.1 cover colours (blue/700, amber/600, gray/700, green/700, red/600, blue/500, green/600).
const COVER_COLOURS = ['#175cd3', '#dc6803', '#3a4151', '#067647', '#d92d20', '#2e90fa', '#079455'];
export const coverColour = (id) => COVER_COLOURS[Math.abs(Number(id) || 0) % COVER_COLOURS.length];

const first = (v) => (Array.isArray(v) ? v[0] : v);

/** URL → shelf query; unknown values fall back to the defaults. */
export function parseShelfQuery(raw = {}) {
    const get = (key) => String(first(typeof raw.get === 'function' ? raw.get(key) : raw[key]) ?? '').trim();
    return {
        q: get('q').slice(0, 120),
        filter: FILTERS.includes(get('filter')) ? get('filter') : 'all',
        sort: SORTS.includes(get('sort')) ? get('sort') : 'recent',
    };
}

/** Reading state from the API progress row. */
export function readingState(book) {
    const pages = Number(book?.pageCount) || 0;
    const last = Number(book?.progress?.lastPage) || 0;
    if (!last) return { state: 'unread', percent: 0, page: 0 };
    if (pages && last >= pages) return { state: 'finished', percent: 100, page: last };
    return { state: 'reading', percent: pages ? Math.min(99, Math.max(1, Math.round((last / pages) * 100))) : 0, page: last };
}

const time = (value) => {
    const t = value ? new Date(value).getTime() : 0;
    return Number.isFinite(t) ? t : 0;
};

export function shelfRows(books, { filter = 'all', sort = 'recent' } = {}) {
    const rows = (Array.isArray(books) ? books : []).map((book) => ({ ...book, reading: readingState(book) }));
    const kept = filter === 'all' ? rows : rows.filter((row) => row.reading.state === filter);
    const byTitle = (a, z) => String(a.title || '').localeCompare(String(z.title || ''), 'th');
    if (sort === 'title') return kept.sort(byTitle);
    if (sort === 'added') return kept.sort((a, z) => time(z.createdAt) - time(a.createdAt) || byTitle(a, z));
    return kept.sort((a, z) => time(z.progress?.updatedAt) - time(a.progress?.updatedAt) || time(z.updatedAt) - time(a.updatedAt));
}

/** A whole page number in 1..total, or null. */
export function clampPage(value, total) {
    const n = Number(value);
    if (!Number.isInteger(n) || !total) return null;
    return n >= 1 && n <= total ? n : null;
}

export const percentOf = (page, total) => (total ? Math.round((Math.min(page, total) / total) * 100) : 0);

/** Next zoom step from the fixed list (fit-width counts as its current scale). */
export function stepZoom(current, direction) {
    const value = typeof current === 'number' ? current : 1;
    if (direction > 0) return ZOOMS.find((z) => z > value + 0.001) ?? ZOOMS[ZOOMS.length - 1];
    return [...ZOOMS].reverse().find((z) => z < value - 0.001) ?? ZOOMS[0];
}

/**
 * 100% = the whole page fits the viewport (Figma L8.1: page height fills the
 * reading area); "พอดีความกว้าง" fills the width. fit = { base, width } scales.
 */
export const relativeZoom = (zoom, fit) => (zoom === FIT ? (fit?.width || 1) / (fit?.base || 1) : zoom);
export const zoomLabel = (zoom, fit) => `${Math.round(relativeZoom(zoom, fit) * 100)}%`;
export const zoomScale = (zoom, fit) => (zoom === FIT ? fit?.width || 1 : (fit?.base || 1) * zoom);

const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
const DATE = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
const DAY = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Bangkok' });

/** "วันนี้ 09:41" · "เมื่อวาน 20:14" · " 12 ต.ค. 69 09:12" (leading space so it reads after "อ่านล่าสุด"). */
export function whenText(value, now = new Date()) {
    const at = value ? new Date(value) : null;
    if (!at || Number.isNaN(at.getTime())) return '';
    const day = DAY.format(at);
    const today = DAY.format(now);
    const yesterday = DAY.format(new Date(now.getTime() - 86_400_000));
    if (day === today) return `วันนี้ ${TIME.format(at)}`;
    if (day === yesterday) return `เมื่อวาน ${TIME.format(at)}`;
    return ` ${DATE.format(at)} ${TIME.format(at)}`;
}

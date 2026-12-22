// URL <-> filter state for /courses and /search. Pure and isomorphic: the
// server page parses `searchParams` with it and the client builds the next URL
// with it, so every filter state is a shareable URL and back/forward work.
//
// Leniency rule: unknown params are dropped and bad values fall back to the
// default (a broken link still shows the catalogue). The limits mirror the
// public API contract (docs/specs/phase1-public.md).

export const Q_MAX = 100;
export const SEARCH_Q_MIN = 2;
export const MAX_CATEGORIES = 20;
export const CATEGORY_TOKEN_MAX = 64;
export const PAGE_MAX = 10_000;
export const PAGE_SIZE = 12;

export const LEVELS = ['beginner', 'intermediate', 'advanced'];
export const FORMATS = ['media', 'video', 'exam', 'classroom', 'tincan'];
export const SORTS = ['popular', 'newest', 'title'];
export const SEARCH_TYPES = ['all', 'courses', 'paths', 'instructors'];
export const DEFAULT_SORT = 'popular';

/** First value of a param from a Next `searchParams` object or a URLSearchParams. */
function readAll(params, key) {
    if (!params) return [];
    if (typeof params.getAll === 'function') return params.getAll(key);
    const value = params[key];
    if (value === undefined || value === null) return [];
    return Array.isArray(value) ? value : [value];
}

function readOne(params, key) {
    const values = readAll(params, key);
    return typeof values[0] === 'string' ? values[0] : '';
}

/** Trim, collapse whitespace, strip control characters, cap at 100 chars. */
export function cleanQuery(value) {
    return String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, Q_MAX)
        .trim();
}

function oneOf(value, allowed, fallback) {
    const v = String(value || '').trim().toLowerCase();
    return allowed.includes(v) ? v : fallback;
}

function parsePage(value) {
    if (!/^\d{1,5}$/.test(String(value || ''))) return 1;
    const n = Number(value);
    return n >= 1 && n <= PAGE_MAX ? n : 1;
}

/**
 * Category tokens: repeated `category=` and/or comma lists. Ids or slugs,
 * de-duplicated, each 1–64 chars, at most 20 (the API's own cap).
 */
export function parseCategories(params) {
    const tokens = [...readAll(params, 'category'), ...readAll(params, 'categories')]
        .flatMap((value) => String(value ?? '').split(','))
        .map((token) => token.trim())
        .filter((token) => token && token.length <= CATEGORY_TOKEN_MAX);
    return [...new Set(tokens)].slice(0, MAX_CATEGORIES);
}

/** Catalogue state from the URL. Always returns every key. */
export function parseCatalogQuery(params) {
    const free = readOne(params, 'free').trim().toLowerCase();
    return {
        q: cleanQuery(readOne(params, 'q')),
        categories: parseCategories(params),
        level: oneOf(readOne(params, 'level'), LEVELS, ''),
        format: oneOf(readOne(params, 'format'), FORMATS, ''),
        free: free === 'true',
        sort: oneOf(readOne(params, 'sort'), SORTS, DEFAULT_SORT),
        page: parsePage(readOne(params, 'page')),
    };
}

export const EMPTY_FILTERS = Object.freeze({ q: '', categories: [], level: '', format: '', free: false });

/** Canonical query string (fixed order, defaults left out). No leading "?". */
export function catalogQueryString(state) {
    const params = new URLSearchParams();
    const q = cleanQuery(state?.q);
    if (q) params.set('q', q);
    for (const id of state?.categories || []) params.append('category', String(id));
    if (LEVELS.includes(state?.level)) params.set('level', state.level);
    if (FORMATS.includes(state?.format)) params.set('format', state.format);
    if (state?.free) params.set('free', 'true');
    if (SORTS.includes(state?.sort) && state.sort !== DEFAULT_SORT) params.set('sort', state.sort);
    if (Number.isInteger(state?.page) && state.page > 1) params.set('page', String(state.page));
    return params.toString();
}

export function catalogHref(state) {
    const qs = catalogQueryString(state);
    return qs ? `/courses?${qs}` : '/courses';
}

/**
 * Apply a change. Any change other than `page` goes back to page 1, so a new
 * filter never lands on an empty page 7.
 */
export function patchCatalogQuery(state, patch) {
    const next = { ...state, ...patch };
    if (!('page' in patch)) next.page = 1;
    return next;
}

/** "ล้างตัวกรอง": category, level, format and free go; search text and sort stay. */
export function clearCatalogFilters(state) {
    return { ...state, categories: [], level: '', format: '', free: false, page: 1 };
}

/** "ล้างตัวกรองทั้งหมด" (B1.1b): the search text goes too; sort stays. */
export function clearCatalogAll(state) {
    return { ...state, ...EMPTY_FILTERS, page: 1 };
}

export function toggleCategory(state, id) {
    const key = String(id);
    const has = state.categories.includes(key);
    return patchCatalogQuery(state, { categories: has ? state.categories.filter((c) => c !== key) : [...state.categories, key] });
}

/** How many narrowing filters are on (search text not counted). */
export function countFilters(state) {
    return (state?.categories?.length || 0) + (state?.level ? 1 : 0) + (state?.format ? 1 : 0) + (state?.free ? 1 : 0);
}

export function hasNarrowing(state) {
    return Boolean(state?.q) || countFilters(state) > 0;
}

/** Stable identity of the result set (page excluded), for keys and comparisons. */
export function filterKey(state) {
    return catalogQueryString({ ...state, page: 1 });
}

// ---------------------------------------------------------------------------
// /search

export function parseSearchQuery(params) {
    return {
        q: cleanQuery(readOne(params, 'q')),
        type: oneOf(readOne(params, 'type'), SEARCH_TYPES, 'all'),
    };
}

export function searchHref({ q, type } = {}) {
    const params = new URLSearchParams();
    const text = cleanQuery(q);
    if (text) params.set('q', text);
    if (SEARCH_TYPES.includes(type) && type !== 'all') params.set('type', type);
    const qs = params.toString();
    return qs ? `/search?${qs}` : '/search';
}

/** Words of a multi-word query, used as "try these" suggestions (B10.2). */
export function queryTerms(q, limit = 3) {
    const words = cleanQuery(q).split(' ').filter((w) => w.length >= SEARCH_Q_MIN);
    if (words.length < 2) return [];
    return [...new Set(words)].slice(0, limit);
}

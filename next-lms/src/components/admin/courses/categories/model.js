// Pure helpers for the course-category page.
//
// Backend notes (reported in 4b): /api/categories has no display order, no
// course count and no coded errors, and PUT replaces every field (an omitted
// code / slug / detail is regenerated or wiped). So a toggle or rename sends
// the stored code, slug, detail and parent back unchanged, and a new Thai
// name gets a generated code (the API would otherwise store an empty code,
// which collides with the next Thai category on the unique index).

import { k } from './strings';

export const PAGE_SIZE = 10;
export const NAME_MAX = 255;
export const IN_USE_MESSAGE = 'Cannot delete category in use by courses';

/** True once the API exposes a display order; until then the column and field stay out. */
export const supportsOrder = (categories) => categories.some((cat) => Object.prototype.hasOwnProperty.call(cat, 'sortOrder'));

export function parseQuery(params) {
    const get = (key) => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) || '';
    const status = ['active', 'inactive'].includes(get('status')) ? get('status') : '';
    return {
        q: String(get('q')).slice(0, 100),
        status,
        page: Math.max(1, Math.min(10_000, Number.parseInt(get('page'), 10) || 1)),
    };
}

export function queryToSearch(query) {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.status) params.set('status', query.status);
    if (query.page > 1) params.set('page', String(query.page));
    const text = params.toString();
    return text ? `?${text}` : '';
}

/** courseCount per category id, from the admin course list (complete only for admins). */
export function countCourses(courses = []) {
    const counts = new Map();
    for (const course of courses) {
        if (course?.categoryId == null) continue;
        const key = String(course.categoryId);
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
}

const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

export function filterCategories(categories, query) {
    const q = query.q.trim().toLowerCase();
    const list = categories.filter((cat) => {
        if (q && !String(cat.name || '').toLowerCase().includes(q)) return false;
        if (query.status === 'active' && !cat.isActive) return false;
        if (query.status === 'inactive' && cat.isActive) return false;
        return true;
    });
    return [...list].sort((a, b) => {
        const order = (Number(a.sortOrder ?? Infinity) - Number(b.sortOrder ?? Infinity)) || 0;
        return Number.isNaN(order) || order === 0 ? collator.compare(a.name || '', b.name || '') : order;
    });
}

export function validateCategory(form, { withOrder = false } = {}) {
    const errors = {};
    const name = String(form.name || '').trim();
    if (!name) errors.name = 'required';
    else if (name.length > NAME_MAX) errors.name = 'long';
    if (withOrder && String(form.sortOrder ?? '').trim() !== '' && !/^\d{1,6}$/.test(String(form.sortOrder).trim())) errors.sortOrder = 'invalid';
    return errors;
}

/** A short unique code for a new category (the API derives an empty code from a Thai name). */
export function newCategoryCode(now = Date.now(), rand = Math.random) {
    return `CAT-${now.toString(36).toUpperCase()}${Math.floor(rand() * 1296).toString(36).toUpperCase().padStart(2, '0')}`.slice(0, 50);
}

export function createPayload(form, { withOrder = false, code = newCategoryCode() } = {}) {
    const payload = { name: String(form.name).trim(), isActive: Boolean(form.isActive), code };
    if (withOrder && String(form.sortOrder ?? '').trim() !== '') payload.sortOrder = Number(form.sortOrder);
    return payload;
}

/** PUT body: the stored row with the edited fields, so nothing else is reset. */
export function updatePayload(row, patch = {}, { withOrder = false } = {}) {
    const payload = {
        name: String(patch.name ?? row.name).trim(),
        code: row.code || row.codeName || undefined,
        slug: row.slug || undefined,
        isActive: patch.isActive ?? Boolean(row.isActive),
        categoryDetail: row.categoryDetail ?? row.detail ?? '',
        mainCategory: row.parentId ? String(row.parentId) : '',
    };
    if (withOrder) {
        const order = patch.sortOrder ?? row.sortOrder;
        if (order !== undefined && order !== '' && order !== null) payload.sortOrder = Number(order);
    }
    return payload;
}

/** The legacy DELETE answers 400 with this text when courses still use the category. */
export const isInUseError = (error) => error?.code === 'CATEGORY_IN_USE' || error?.code === 'CATEGORY_HAS_CHILDREN' || (error?.status === 400 && /in use/i.test(String(error?.message || '')));
export const isDuplicateError = (error) => error?.code === 'CATEGORY_EXISTS' || error?.code === 'CATEGORY_CODE_EXISTS' || (error?.status === 409 && !isInUseError(error));

/** Coded API error → Thai text (the API's own Thai is used only for generic and server errors). */
export function categoryErrorText(res, fallback) {
    const code = res?.error?.code;
    if (code && k.code[code]) return k.code[code];
    if (res?.status === 0 || res?.status >= 500 || res?.status === 401 || res?.status === 403) return res.error?.message || fallback;
    return fallback;
}

/** Display order: sortOrder, then name (what the list shows and what /reorder receives). */
export function byOrder(categories) {
    return [...categories].sort((a, b) => (Number(a.sortOrder ?? Infinity) - Number(b.sortOrder ?? Infinity)) || String(a.name).localeCompare(String(b.name), 'th'));
}

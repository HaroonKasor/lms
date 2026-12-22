// Learner book endpoints (docs/specs/phase6-books.md). Every call resolves to
// apiFetch's { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

const MAX_PAGES = 10; // 10 × 50 books; the shelf filters and sorts on the client

/** Every book the learner may read (the API pages at 50). */
export async function getShelf(query) {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
        const params = new URLSearchParams({ page: String(page), limit: '50' });
        if (query) params.set('query', query);
        const res = await apiFetch(`/api/books?${params}`);
        if (!res.ok) return res;
        const batch = Array.isArray(res.data?.items) ? res.data.items : [];
        items.push(...batch);
        if (items.length >= (Number(res.data?.total) || 0) || batch.length < 50) break;
    }
    return { ok: true, status: 200, data: { items } };
}

export const getBook = (id) => apiFetch(`/api/books/${encodeURIComponent(id)}`);
export const saveProgress = (id, page) => apiFetch(`/api/books/${encodeURIComponent(id)}/progress`, { method: 'PUT', body: { page } });
export const addBookmark = (id, page) => apiFetch(`/api/books/${encodeURIComponent(id)}/bookmarks`, { method: 'POST', body: { page } });
export const removeBookmark = (id, page) => apiFetch(`/api/books/${encodeURIComponent(id)}/bookmarks/${encodeURIComponent(page)}`, { method: 'DELETE' });
export const fileUrl = (id) => `/api/books/${encodeURIComponent(id)}/file`;

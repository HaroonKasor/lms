// Thin wrappers for /api/admin/books/** (docs/specs/phase6-books.md). Every
// call resolves to apiFetch's { ok, status, data, error } and never throws.
// The upload goes through XMLHttpRequest because fetch() cannot report upload
// progress. pdfPath / pageCount / coverPath are server-only: the JSON bodies
// are built by model.bookPayload(), which never includes them.

import { apiFetch, normaliseError } from '@/lib/client/apiFetch';

const base = '/admin-dashboard/e-publication';
const enc = (value) => encodeURIComponent(String(value));

export const ROUTES = {
    list: base,
    create: `${base}?new=1`,
    edit: (id) => `${base}?edit=${enc(id)}`,
    reader: (id) => `/books/${enc(id)}`,
};

export const listBooks = (signal) => apiFetch('/api/admin/books', { signal });
export const getBook = (id, signal) => apiFetch(`/api/admin/books/${enc(id)}`, { signal });
export const createBook = (body) => apiFetch('/api/admin/books', { method: 'POST', body });
export const updateBook = (id, body) => apiFetch(`/api/admin/books/${enc(id)}`, { method: 'PATCH', body });
/** 409 BOOK_IN_USE carries data.error.courseIds (direct and section bindings). */
export const deleteBook = (id) => apiFetch(`/api/admin/books/${enc(id)}`, { method: 'DELETE' });
export const publishBook = (id) => apiFetch(`/api/admin/books/${enc(id)}/publish`, { method: 'POST' });
export const hideBook = (id) => apiFetch(`/api/admin/books/${enc(id)}/hide`, { method: 'POST' });
/** 204, or 404 COVER_NOT_FOUND when the book has no cover. */
export const deleteCover = (id) => apiFetch(`/api/admin/books/${enc(id)}/cover`, { method: 'DELETE' });
export const bindCourses = (id, courseIds) => apiFetch(`/api/admin/books/${enc(id)}/courses`, { method: 'PUT', body: { courseIds } });
/** Course names for the "คอร์สที่เชื่อม" column and picker (the API scopes it to the viewer). */
export const listCourses = (signal) => apiFetch('/api/admin/courses', { signal });

/**
 * POST /api/admin/books/:id/upload — multipart `pdf` and/or `cover`.
 * onProgress(0–100) follows the request body; 100 is reported only after the
 * server accepted the file (it validates magic bytes, pages and encryption).
 */
export function uploadBookFiles(id, { pdf, cover } = {}, { onProgress, signal } = {}) {
    return new Promise((resolve) => {
        const fail = (code, status = 0, data = null) => resolve({ ok: false, status, data, error: { status, code, message: '', field: null } });
        if (typeof XMLHttpRequest === 'undefined' || typeof FormData === 'undefined') {
            fail('NETWORK_ERROR');
            return;
        }
        const form = new FormData();
        if (pdf) form.append('pdf', pdf, pdf.name || 'book.pdf');
        if (cover) form.append('cover', cover, cover.name || 'cover');
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/admin/books/${enc(id)}/upload`);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(99, Math.floor((event.loaded / event.total) * 100)));
        };
        xhr.onerror = () => fail('NETWORK_ERROR');
        xhr.onabort = () => fail('ABORTED');
        xhr.onload = () => {
            let data = null;
            try {
                data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
            } catch {
                data = null;
            }
            if (xhr.status >= 200 && xhr.status < 300) {
                onProgress?.(100);
                resolve({ ok: true, status: xhr.status, data });
                return;
            }
            resolve({ ok: false, status: xhr.status, data, error: { status: xhr.status, ...normaliseError(xhr.status, data) } });
        };
        signal?.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(form);
    });
}

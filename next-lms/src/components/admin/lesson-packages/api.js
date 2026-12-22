// Thin wrappers for /api/admin/lesson-packages/** (docs/specs/phase6-lesson-packages.md).
// Every call resolves to apiFetch's { ok, status, data, error } and never throws.
// 409 bodies keep their extras under data.error (usage, courseIds).

import { apiFetch } from '@/lib/client/apiFetch';

const base = '/admin-dashboard/builder';
const enc = (value) => encodeURIComponent(String(value));
const root = (id) => `/api/admin/lesson-packages/${enc(id)}`;

export const ROUTES = {
    list: base,
    create: `${base}?new=1`,
    edit: (id) => `${base}?edit=${enc(id)}`,
};

export const listPackages = (signal) => apiFetch('/api/admin/lesson-packages', { signal });
export const getPackage = (id, signal) => apiFetch(root(id), { signal });
export const createPackage = (body) => apiFetch('/api/admin/lesson-packages', { method: 'POST', body });
export const updatePackage = (id, body) => apiFetch(root(id), { method: 'PATCH', body });
export const deletePackage = (id) => apiFetch(root(id), { method: 'DELETE' });
export const createPage = (id, body) => apiFetch(`${root(id)}/pages`, { method: 'POST', body });
export const updatePage = (id, pageId, body) => apiFetch(`${root(id)}/pages/${enc(pageId)}`, { method: 'PATCH', body });
export const deletePage = (id, pageId) => apiFetch(`${root(id)}/pages/${enc(pageId)}`, { method: 'DELETE' });
export const reorderPages = (id, pageIds) => apiFetch(`${root(id)}/reorder`, { method: 'POST', body: { pageIds } });
export const publishPackage = (id) => apiFetch(`${root(id)}/publish`, { method: 'POST' });
/** Back to draft (409 PACKAGE_IN_USE with `usage` while an active section uses it; 409 PACKAGE_NOT_PUBLISHED). */
export const unpublishPackage = (id) => apiFetch(`${root(id)}/unpublish`, { method: 'POST' });
export const listCourses = (signal) => apiFetch('/api/admin/courses', { signal });

/** POST …/images (multipart `image`) → { imageRef }. The server checks magic bytes and size. */
export function uploadImage(id, file) {
    const form = new FormData();
    form.append('image', file, file.name || 'image');
    return apiFetch(`${root(id)}/images`, { method: 'POST', body: form });
}

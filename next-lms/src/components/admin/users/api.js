// Thin wrappers over apiFetch for the user admin pages. Every call resolves to
// apiFetch's { ok, status, data, error } and never throws.
// Contracts: /api/users (legacy CRUD, src/app/api/users/route.js),
// docs/specs/phase2-account.md (trash / restore / purge-now / reopen),
// docs/specs/phase4-user-import.md (CSV import), /api/groups.

import { apiFetch } from '@/lib/client/apiFetch';

const base = '/admin-dashboard/manage-user';

export const ROUTES = {
    list: `${base}/users`,
    trash: `${base}/users?status=trash`,
    create: `${base}/create`,
    detail: (id) => `${base}/users/${encodeURIComponent(id)}`,
    edit: (id) => `${base}/users/${encodeURIComponent(id)}/edit`,
    importCsv: `${base}/import`,
    template: '/api/admin/users/import/template',
    errorsCsv: (importId) => `/api/admin/users/import/${encodeURIComponent(importId)}/errors.csv`,
};

const id = (value) => encodeURIComponent(String(value));

export const listUsers = (signal) => apiFetch('/api/users', { signal });
export const listGroups = (signal) => apiFetch('/api/groups', { signal });
export const createUser = (body) => apiFetch('/api/users', { method: 'POST', body });
export const updateUser = (userId, body) => apiFetch(`/api/users?id=${id(userId)}`, { method: 'PUT', body });
export const setPassword = (userId, password) => apiFetch(`/api/users?id=${id(userId)}`, { method: 'PATCH', body: { password } });
export const sendResetLink = (email) => apiFetch('/api/auth/forgot-password', { method: 'POST', body: { email } });
export const listEnrolments = (userId, signal) => apiFetch(`/api/enrollments?userId=${id(userId)}`, { signal });
/** Effective permissions per module and where they come from (rbac.md §14, admin only). */
export const getUserPermissions = (userId, signal) => apiFetch(`/api/users/${id(userId)}/permissions`, { signal });

export const trashUser = (userId) => apiFetch(`/api/admin/users/${id(userId)}`, { method: 'DELETE' });
export const restoreUser = (userId) => apiFetch(`/api/admin/users/${id(userId)}/restore`, { method: 'POST' });
export const reopenUser = (userId) => apiFetch(`/api/admin/users/${id(userId)}/reopen`, { method: 'POST' });
export const purgeUser = (userId, confirmText) =>
    apiFetch(`/api/admin/users/${id(userId)}/purge-now`, { method: 'POST', body: { confirmText } });
export const listTrashPage = (page, signal) => apiFetch(`/api/admin/users/trash?page=${Number(page) || 1}&pageSize=100`, { signal });

/** Every trash page (100 per request, capped at 50 pages). */
export async function listAllTrash(signal) {
    const items = [];
    for (let page = 1; page <= 50; page += 1) {
        const result = await listTrashPage(page, signal);
        if (!result.ok) return result;
        const batch = Array.isArray(result.data?.items) ? result.data.items : [];
        items.push(...batch);
        const total = Number(result.data?.total) || 0;
        if (batch.length === 0 || items.length >= total) break;
    }
    return { ok: true, status: 200, data: { items } };
}

export function previewImport(file) {
    const body = new FormData();
    body.append('file', file);
    return apiFetch('/api/admin/users/import/preview', { method: 'POST', body });
}

export const confirmImport = (importId, sendInvitations) =>
    apiFetch(`/api/admin/users/import/${id(importId)}/confirm`, { method: 'POST', body: { sendInvitations: Boolean(sendInvitations) } });

/** Run `task` over items one at a time (bulk actions: no request burst, stable order). */
export async function runSequential(items, task) {
    const results = [];
    for (const item of items) {
        results.push({ item, result: await task(item) });
    }
    return results;
}

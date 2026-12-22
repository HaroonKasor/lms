// Thin wrappers over apiFetch for the group pages (src/app/api/groups/route.js)
// and the group permissions API (docs/specs/rbac.md §14, phase 1c).

import { apiFetch } from '@/lib/client/apiFetch';

export const ROUTES = {
    list: '/admin-dashboard/group',
    create: '/admin-dashboard/group/create',
    detail: (id) => `/admin-dashboard/group/${encodeURIComponent(id)}`,
    edit: (id) => `/admin-dashboard/group/edit/${encodeURIComponent(id)}`,
    user: (id) => `/admin-dashboard/manage-user/users/${encodeURIComponent(id)}`,
};

const id = (value) => encodeURIComponent(String(value));

export const listGroups = (signal) => apiFetch('/api/groups', { signal });
export const getGroup = (groupId, signal) => apiFetch(`/api/groups?id=${id(groupId)}`, { signal });
export const createGroup = (body) => apiFetch('/api/groups', { method: 'POST', body });
export const updateGroup = (groupId, body) => apiFetch(`/api/groups?id=${id(groupId)}`, { method: 'PUT', body });
export const deleteGroup = (groupId) => apiFetch(`/api/groups?id=${id(groupId)}`, { method: 'DELETE' });

// Membership (adds / removes one user; no role change). 403 ADMIN_ONLY /
// DEMO_PROTECTED when the group carries permissions (rbac.md §6).
export const addMember = (groupId, memberId) => apiFetch('/api/groups', { method: 'POST', body: { groupId: Number(groupId), memberId: Number(memberId) } });
export const removeMember = (groupId, memberId) => apiFetch(`/api/groups?id=${id(groupId)}&memberId=${id(memberId)}`, { method: 'DELETE' });

// Permissions (main admin only; anyone else gets 403 ADMIN_ONLY).
export const getCatalogue = (signal) => apiFetch('/api/admin/rbac/modules', { signal });
export const getGroupPermissions = (groupId, signal) => apiFetch(`/api/admin/groups/${id(groupId)}/permissions`, { signal });
export const saveGroupPermissions = (groupId, body) => apiFetch(`/api/admin/groups/${id(groupId)}/permissions`, { method: 'PUT', body });

// R6.1 preview: the spec's route (rbac.md §8). There is no backend yet, so the
// entry button stays hidden unless NEXT_PUBLIC_RBAC_PREVIEW=1.
export const PREVIEW_ENABLED = process.env.NEXT_PUBLIC_RBAC_PREVIEW === '1';
export const startPreview = (groupId) => apiFetch(`/api/admin/groups/${id(groupId)}/preview`, { method: 'POST' });

/**
 * Run `task` over `items` with at most `limit` requests in flight (the list
 * page reads each group's grants; no burst, results in input order).
 */
export async function runLimited(items, limit, task) {
    const results = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const index = next;
            next += 1;
            results[index] = await task(items[index], index);
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
    return results;
}

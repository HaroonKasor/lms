// /api/admin/certificate-templates/** (phase2-account.md). Admin only.
// Every call resolves to apiFetch's { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

const base = '/admin-dashboard/learn/certificate-template';
const id = (value) => encodeURIComponent(String(value));

export const ROUTES = {
    list: base,
    create: `${base}?new=1`,
    edit: (tid) => `${base}?edit=${id(tid)}`,
    courses: '/admin-dashboard/learn/course',
};

export const listTemplates = (signal) => apiFetch('/api/admin/certificate-templates', { signal });
export const getTemplate = (tid, signal) => apiFetch(`/api/admin/certificate-templates/${id(tid)}`, { signal });
export const createTemplate = (body) => apiFetch('/api/admin/certificate-templates', { method: 'POST', body });
export const updateTemplate = (tid, body) => apiFetch(`/api/admin/certificate-templates/${id(tid)}`, { method: 'PATCH', body });
export const deleteTemplate = (tid) => apiFetch(`/api/admin/certificate-templates/${id(tid)}`, { method: 'DELETE' });

/**
 * POST …/:id/preview → PDF bytes. apiFetch reads JSON / text, so this one call
 * uses fetch directly; errors are read as the coded JSON envelope.
 */
export async function previewPdf(tid) {
    try {
        const response = await fetch(`/api/admin/certificate-templates/${id(tid)}/preview`, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/pdf' } });
        const type = response.headers.get('content-type') || '';
        if (response.ok && type.includes('application/pdf')) return { ok: true, status: response.status, blob: await response.blob() };
        let error = { code: `HTTP_${response.status}`, message: '' };
        try {
            const body = await response.json();
            if (body?.error) error = { code: String(body.error.code || error.code), message: String(body.error.message || '') };
        } catch {
            // not JSON
        }
        return { ok: false, status: response.status, error };
    } catch {
        return { ok: false, status: 0, error: { code: 'NETWORK_ERROR', message: '' } };
    }
}

// Reads for the report pages (docs/specs/phase5-reports.md). Every list call
// resolves to apiFetch's { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

/** Query object → "?a=1&b=2" (empty values left out). */
export function qs(params) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        search.set(key, String(value));
    }
    const text = search.toString();
    return text ? `?${text}` : '';
}

export const getReport = (name, params, signal) => apiFetch(`/api/admin/reports/${encodeURIComponent(name)}${qs(params)}`, { signal });
export const getAudit = (params, signal) => apiFetch(`/api/admin/audit${qs(params)}`, { signal });
export const getConsent = (params, signal) => apiFetch(`/api/admin/cookie-consent-logs${qs(params)}`, { signal });
export const getHealth = (signal) => apiFetch('/api/admin/health', { signal });
export const getChatAnalytics = (weeks, signal) => apiFetch(`/api/reports/chat-analytics${qs({ weeks })}`, { signal });
export const getAiFeedback = (params, signal) => apiFetch(`/api/reports/ai-feedback${qs(params)}`, { signal });
export const getAiWeekly = (weeks, signal) => apiFetch(`/api/reports/ai-insight-weekly${qs({ weeks })}`, { signal });
export const getCourses = (signal) => apiFetch('/api/admin/courses', { signal });
/** Admin only: the certificate approval queue (all courses, all dates); `total` is the pending count. */
export const getCertificateQueueTotal = (signal) => apiFetch('/api/admin/courses/certificates?page=1&pageSize=1', { signal });
export const getGroups = (signal) => apiFetch('/api/groups', { signal });
export const getUsers = (signal) => apiFetch('/api/users', { signal });

/**
 * CSV download through an export URL. Returns { ok } or { ok:false, status, code,
 * message }; the file is saved through a temporary object URL.
 */
export async function downloadCsv(url, filename) {
    let response;
    try {
        response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/csv' } });
    } catch {
        return { ok: false, status: 0, code: 'NETWORK_ERROR', message: '' };
    }
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !type.includes('text/csv')) {
        let code = `HTTP_${response.status}`;
        let message = '';
        try {
            const body = await response.json();
            code = String(body?.error?.code || code);
            message = String(body?.error?.message || '');
        } catch {
            // not JSON
        }
        return { ok: false, status: response.status, code, message };
    }
    const blob = await response.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return { ok: true, status: response.status };
}

// Thin wrappers over apiFetch for /api/admin/questionnaires/** (phase3-questionnaire.md).
// Every call resolves to apiFetch's { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

const base = '/admin-dashboard/learn/questionnaire';
const id = (value) => encodeURIComponent(String(value));

export const ROUTES = {
    list: base,
    create: `${base}?new=1`,
    edit: (qid) => `${base}?edit=${id(qid)}`,
    results: (qid) => `${base}?results=${id(qid)}`,
};

export const PAGE_SIZE = 20;

export function listQuestionnaires({ q = '', status = '', page = 1 } = {}, signal) {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (q.trim().length >= 2) params.set('q', q.trim().slice(0, 100));
    if (status) params.set('status', status);
    return apiFetch(`/api/admin/questionnaires?${params}`, { signal });
}
export const getQuestionnaire = (qid, signal) => apiFetch(`/api/admin/questionnaires/${id(qid)}`, { signal });
export const createQuestionnaire = (body) => apiFetch('/api/admin/questionnaires', { method: 'POST', body });
export const replaceQuestionnaire = (qid, body) => apiFetch(`/api/admin/questionnaires/${id(qid)}`, { method: 'PUT', body });
export const patchQuestionnaire = (qid, body) => apiFetch(`/api/admin/questionnaires/${id(qid)}`, { method: 'PATCH', body });
export const duplicateQuestionnaire = (qid) => apiFetch(`/api/admin/questionnaires/${id(qid)}/duplicate`, { method: 'POST' });
export const deleteQuestionnaire = (qid) => apiFetch(`/api/admin/questionnaires/${id(qid)}`, { method: 'DELETE' });
export const getResults = (qid, signal) => apiFetch(`/api/admin/questionnaires/${id(qid)}/results`, { signal });

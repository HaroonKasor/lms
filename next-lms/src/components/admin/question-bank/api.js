// apiFetch wrappers for /api/admin/question-bank/** (docs/specs/phase4-question-bank.md §5).
// Every call resolves to { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

const enc = encodeURIComponent;
const base = '/api/admin/question-bank';

export const QB_ROUTES = {
    banks: '/admin-dashboard/question-bank',
    bank: (id) => `/admin-dashboard/question-bank?bank=${enc(id)}`,
    question: (bankId, questionId) => `/admin-dashboard/question-bank?bank=${enc(bankId)}&question=${enc(questionId)}`,
    newQuestion: (bankId) => `/admin-dashboard/question-bank?bank=${enc(bankId)}&question=new`,
    importer: (bankId) => `/admin-dashboard/question-bank?bank=${enc(bankId)}&import=1`,
    sets: '/admin-dashboard/question-bank?tab=sets',
    set: (id) => `/admin-dashboard/question-bank?set=${enc(id)}`,
    newSet: '/admin-dashboard/question-bank?set=new',
};

const query = (params) => {
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== '' && value !== null && value !== undefined) p.set(key, String(value));
    const text = p.toString();
    return text ? `?${text}` : '';
};

/** GET banks → { items, page, pageSize, total }; search `q` and paging run on the server (pageSize ≤ 100). */
export const listBanks = (status = 'active', extra = {}) => apiFetch(`${base}/banks${query({ status, ...extra })}`);
export const createBank = (body) => apiFetch(`${base}/banks`, { method: 'POST', body });
export const getBank = (id) => apiFetch(`${base}/banks/${enc(id)}`);
export const updateBank = (id, body) => apiFetch(`${base}/banks/${enc(id)}`, { method: 'PATCH', body });

export const createCategory = (bankId, body) => apiFetch(`${base}/banks/${enc(bankId)}/categories`, { method: 'POST', body });
export const updateCategory = (bankId, id, body) => apiFetch(`${base}/banks/${enc(bankId)}/categories/${enc(id)}`, { method: 'PATCH', body });
export const deleteCategory = (bankId, id) => apiFetch(`${base}/banks/${enc(bankId)}/categories/${enc(id)}`, { method: 'DELETE' });

/** { items (no answer keys), page, pageSize, total } */
export const listQuestions = (bankId, params) => apiFetch(`${base}/banks/${enc(bankId)}/questions${query(params)}`);
export const createQuestion = (bankId, body) => apiFetch(`${base}/banks/${enc(bankId)}/questions`, { method: 'POST', body });
export const getQuestion = (id) => apiFetch(`${base}/questions/${enc(id)}`);
export const updateQuestion = (id, body) => apiFetch(`${base}/questions/${enc(id)}`, { method: 'PATCH', body });
export const archiveQuestion = (id) => apiFetch(`${base}/questions/${enc(id)}`, { method: 'DELETE' });

export function importQuestions(bankId, file, { dryRun }) {
    const body = new FormData();
    body.append('file', file);
    return apiFetch(`${base}/banks/${enc(bankId)}/import${dryRun ? '?dryRun=1' : ''}`, { method: 'POST', body });
}

/** Same-origin CSV download (template or export) without exposing anything to other origins. */
export async function downloadCsv(path, fileName) {
    try {
        const res = await fetch(path, { credentials: 'same-origin' });
        if (!res.ok) return false;
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    } catch {
        return false;
    }
}
export const templatePath = (bankId) => `${base}/banks/${enc(bankId)}/import/template`;
export const exportPath = (bankId) => `${base}/banks/${enc(bankId)}/export`;

export const listExamSets = () => apiFetch(`${base}/exam-sets`);
export const getQuiz = (id) => apiFetch(`${base}/quizzes/${enc(id)}`);
export const createQuiz = (body) => apiFetch(`${base}/quizzes`, { method: 'POST', body });
export const saveQuizRules = (id, body) => apiFetch(`${base}/quizzes/${enc(id)}/rules`, { method: 'PUT', body });
export const listCourses = () => apiFetch('/api/admin/courses');

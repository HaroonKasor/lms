// Thin wrappers over apiFetch for the course admin pages. Every call
// resolves to apiFetch's { ok, status, data, error } and never throws.
// Paths and shapes: docs/specs/course-authoring.md, phase3-questionnaire.md,
// phase2-account.md, phase4-question-bank.md and the route files.

import { apiFetch } from '@/lib/client/apiFetch';

export const ROUTES = {
    list: '/admin-dashboard/learn/course',
    create: '/admin-dashboard/learn/course?new=1',
    edit: (id, step) => `/admin-dashboard/learn/course?edit=${encodeURIComponent(id)}${step ? `&step=${step}` : ''}`,
    learnerView: (id) => `/courses/${encodeURIComponent(id)}`,
    // Rounds & learners belong to 4c; flip ROUNDS_READY when that page lands.
    rounds: (id) => `/admin-dashboard/learn/course/${encodeURIComponent(id)}/rounds`,
    mediaCourse: (id) => `/admin-dashboard/media/courses?edit=${encodeURIComponent(id)}`,
};
export const ROUNDS_READY = true;
export const MEDIA_ADMIN_READY = true;

export const listCourses = (signal) => apiFetch('/api/admin/courses', { signal });
/** One server page: { courses (with enrollmentCount / learnerCount), page, pageSize, total }. */
export function listCoursesPage(params, signal) {
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== '' && value !== null && value !== undefined) p.set(key, String(value));
    return apiFetch(`/api/admin/courses?${p}`, { signal });
}
/** Who may be named an instructor: admins get every staff member, instructors only themselves. */
export const listInstructorOptions = (signal) => apiFetch('/api/admin/courses/instructor-options', { signal });
export const getCourse = (id, signal) => apiFetch(`/api/admin/courses/${encodeURIComponent(id)}`, { signal });
export const createDraft = (body) => apiFetch('/api/admin/courses/draft', { method: 'POST', body });
export const updateCourse = (id, body) => apiFetch(`/api/admin/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body });
export const deleteCourse = (id) => apiFetch(`/api/admin/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });

export function uploadCover(file) {
    const body = new FormData();
    body.append('file', file);
    return apiFetch('/api/admin/courses/cover', { method: 'POST', body });
}

export const bindQuestionnaire = (id, questionnaireId) =>
    apiFetch(`/api/admin/courses/${encodeURIComponent(id)}/questionnaire`, { method: 'PUT', body: { questionnaireId } });
export const bindCertificateTemplate = (id, templateId) =>
    apiFetch(`/api/admin/courses/${encodeURIComponent(id)}/certificate-template`, { method: 'PUT', body: { templateId } });

export const listCategories = (signal) => apiFetch('/api/categories', { signal });
export const listMediaCourses = (signal) => apiFetch('/api/admin/media/courses', { signal });
export const listQuestionBanks = (signal) => apiFetch('/api/admin/question-bank/banks', { signal });
export const getQuestionBank = (id, signal) => apiFetch(`/api/admin/question-bank/banks/${encodeURIComponent(id)}`, { signal });
export const listCourseQuizzes = (courseId, signal) => apiFetch(`/api/quizzes?courseId=${encodeURIComponent(courseId)}`, { signal });
/** Bank-backed exam sets the caller may bind (admins: all; instructors: their courses'). */
export const listExamSets = (signal) => apiFetch('/api/admin/question-bank/exam-sets', { signal });
export const listQuestionnaires = (signal) => apiFetch('/api/admin/questionnaires?status=enabled&pageSize=50', { signal });
export const listCertificateTemplates = (signal) => apiFetch('/api/admin/certificate-templates', { signal });

/** Run `task` over items one at a time (bulk actions: no request burst, stable order). */
export async function runSequential(items, task) {
    const results = [];
    for (const item of items) {
        results.push({ item, result: await task(item) });
    }
    return results;
}

// Reads for the admin / instructor home. Every call resolves to apiFetch's
// { ok, status, data, error } and never throws.
//   GET /api/admin/dashboard?range=   docs/specs/phase5-reports.md (scoped for instructors)
//   GET /api/admin/stats              totals: public courses, pending approvals (admin)
//   GET /api/admin/audit              latest activity (admin only; details are not shown)
//   GET /api/admin/media/transcripts  failed transcript jobs (+ media titles)
//   GET /api/admin/courses            the instructor's own courses (API-filtered)

import { apiFetch } from '@/lib/client/apiFetch';

export const ROUTES = {
    home: '/admin-dashboard',
    enrolment: '/admin-dashboard/learn/enrollment',
    audit: '/admin-dashboard/report/audit-log',
    transcripts: '/admin-dashboard/media/transcripts',
    learnerStatus: (courseId) => `/admin-dashboard/learn/learner-status?courseId=${encodeURIComponent(courseId)}`,
};

export const getDashboard = (range, signal) => apiFetch(`/api/admin/dashboard?range=${encodeURIComponent(range)}`, { signal });
export const getStats = (signal) => apiFetch('/api/admin/stats', { signal });
export const getActivity = (signal) => apiFetch('/api/admin/audit?pageSize=5', { signal });
export const getFailedTranscripts = (signal) => apiFetch('/api/admin/media/transcripts?status=FAILED', { signal });
export const getMediaItems = (signal) => apiFetch('/api/admin/media/items?pageSize=100', { signal });
export const getMyCourses = (signal) => apiFetch('/api/admin/courses', { signal });

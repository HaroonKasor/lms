// Pure helpers for the certificate request queue.

import { shortThaiDate } from '@/components/admin/rounds/model';

/** API request row → what the table shows. Only display fields are read. */
export function toRow(request) {
    const enrollment = request?.enrollment || {};
    const user = enrollment.organization_users?.users || {};
    const first = String(user.profile?.firstName || '').trim();
    const last = String(user.profile?.lastName || '').trim();
    const name = [first, last].filter(Boolean).join(' ') || user.username || `#${enrollment.userId ?? ''}`;
    return {
        id: String(request.id),
        name,
        username: user.username || '',
        courseId: enrollment.courses?.id != null ? String(enrollment.courses.id) : '',
        courseTitle: enrollment.courses?.title || '',
        completedAt: enrollment.completedAt || null,
        completedText: shortThaiDate(enrollment.completedAt) || '—',
        createdAt: request.createdAt || null,
    };
}

export function filterRows(rows, { q = '', course = '' } = {}) {
    const needle = q.trim().toLowerCase();
    return rows.filter((row) => {
        if (course && row.courseId !== course) return false;
        if (needle && !`${row.name} ${row.username} ${row.courseTitle}`.toLowerCase().includes(needle)) return false;
        return true;
    });
}

export function courseOptions(rows) {
    const seen = new Map();
    for (const row of rows) if (row.courseId && !seen.has(row.courseId)) seen.set(row.courseId, row.courseTitle);
    return [...seen].map(([value, label]) => ({ value, label }));
}

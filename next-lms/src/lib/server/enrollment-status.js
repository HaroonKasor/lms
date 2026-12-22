// Enrolment DB status -> the legacy upper-case status GET /api/enrollments
// sends (and the PATCH route compares against).
//
// REJECTED and SUSPENDED used to fall through to APPROVED, so a rejected
// request showed as "กำลังเรียน" with a "เรียนต่อ" button.

export const LEGACY_STATUSES = ['PENDING', 'APPROVED', 'LEARNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED', 'SUSPENDED'];

export function toLegacyStatus(status) {
    const value = String(status || '').toUpperCase();
    if (LEGACY_STATUSES.includes(value)) {
        return value;
    }
    if (value === 'COMPLETED') return 'COMPLETED';
    if (value === 'DROPPED') return 'FAILED';
    if (value === 'CANCELLED') return 'CANCELLED';
    return 'APPROVED';
}

export function resolveLegacyStatus(enrollment, autoApproveByCourseId = {}) {
    if (!enrollment || typeof enrollment !== 'object') {
        return toLegacyStatus(enrollment);
    }

    const direct = toLegacyStatus(enrollment.status);
    if (LEGACY_STATUSES.includes(direct)) {
        const dbStatus = String(enrollment.status || '').toLowerCase();
        if (!['enrolled', 'in_progress', 'completed', 'dropped', 'cancelled'].includes(dbStatus)) {
            return direct;
        }
    }

    const dbStatus = String(enrollment.status || '').toLowerCase();
    const progress = Number(enrollment.progressPercent ?? enrollment.progress ?? 0);
    const safeProgress = Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0;
    const hasStarted = Boolean(enrollment.startedAt) || safeProgress > 0;

    if (dbStatus === 'completed' || Boolean(enrollment.completedAt)) return 'COMPLETED';
    if (dbStatus === 'dropped') return 'FAILED';
    if (dbStatus === 'cancelled') return 'CANCELLED';

    if (dbStatus === 'in_progress') {
        return hasStarted ? 'LEARNING' : 'APPROVED';
    }

    if (dbStatus === 'enrolled') {
        const courseKey = String(enrollment?.courses?.id || enrollment?.courseId || '').trim();
        const autoApprove = courseKey && typeof autoApproveByCourseId?.[courseKey] === 'boolean'
            ? Boolean(autoApproveByCourseId[courseKey])
            : true;
        return autoApprove ? 'APPROVED' : 'PENDING';
    }

    return 'APPROVED';
}

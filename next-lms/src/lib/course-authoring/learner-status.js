// One learner-status vocabulary for the admin round/enrolment views (4c items 3 and 10).
export const LEARNER_STATUSES = ['pending', 'rejected', 'cancelled', 'suspended', 'completed', 'failed', 'learning', 'not_started'];

export function learnerStatus(enrollment) {
    const status = String(enrollment?.status || '');
    if (['pending', 'rejected', 'cancelled', 'suspended', 'completed'].includes(status)) return status;
    if (status === 'dropped') return 'failed';
    if (enrollment?.startedAt || Number(enrollment?.progressPercent || 0) > 0 || status === 'in_progress') return 'learning';
    return 'not_started';
}

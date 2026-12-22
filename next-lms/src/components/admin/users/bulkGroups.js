// Pure helpers for the bulk add-to / remove-from group dialog (Figma R4.2,
// R4.3). Unit tested in bulkGroups.test.js.

/**
 * Pre-check: who will be sent, who is skipped and why.
 * add: already a member → skip ('already'); remove: not a member → skip ('notMember').
 * Returns [{ user, action: 'run' | 'skip', reason? }] in the given order.
 */
export function bulkGroupPlan(users, groupCode, mode = 'add') {
    const code = String(groupCode || '').toUpperCase();
    return (users || []).map((user) => {
        const member = (user.groups || []).map((item) => String(item).toUpperCase()).includes(code);
        if (mode === 'add' && member) return { user, action: 'skip', reason: 'already' };
        if (mode === 'remove' && !member) return { user, action: 'skip', reason: 'notMember' };
        return { user, action: 'run' };
    });
}

/** Server refusals that are a skip with a reason, not a failure (rbac.md §6). */
const REFUSALS = new Set(['DEMO_PROTECTED', 'ADMIN_ONLY', 'LAST_ADMIN']);

/**
 * Merge the plan with the per-user results of runSequential (same order as
 * the 'run' rows). Each row: { user, state: 'done' | 'skip' | 'failed', reason?, message? }.
 * The server's own message wins over the fallback copy (ui rules §6).
 */
export function bulkGroupOutcome(plan, results) {
    const byId = new Map((results || []).map((entry) => [String(entry.item?.user?.id), entry.result]));
    return (plan || []).map((row) => {
        if (row.action !== 'run') return { user: row.user, state: 'skip', reason: row.reason };
        const result = byId.get(String(row.user.id));
        if (!result) return { user: row.user, state: 'failed', reason: 'unknown' };
        if (result.ok) return { user: row.user, state: 'done' };
        const code = result.error?.code;
        if (result.status === 403 && REFUSALS.has(code)) return { user: row.user, state: 'skip', reason: code, message: result.error?.message || '' };
        if (code === 'LAST_ADMIN') return { user: row.user, state: 'skip', reason: code, message: result.error?.message || '' };
        return { user: row.user, state: 'failed', reason: code || 'unknown', message: result.error?.message || '' };
    });
}

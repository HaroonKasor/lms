// RBAC phase 1b: loads a user's group grants from the database and feeds the
// pure evaluator (./can). Nothing decides with it yet: today it serves shadow
// mode and later the switch (docs/specs/rbac.md §5.2, §9).
import prisma from '@/lib/prisma';
import { effectivePermissions } from './can';
import { builtInRole } from './catalogue';

const CACHE_MAX = 2000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

/**
 * The user's groups (departments) with their grants. Inactive groups are
 * returned with active:false so the evaluator ignores them; unknown module keys
 * are returned as stored (the evaluator ignores them; editors keep them).
 */
export async function loadUserGroups({ userId, organizationId, db = prisma }) {
    const rows = await db.department_users.findMany({
        where: { user_id: BigInt(userId), organization_id: BigInt(organizationId) },
        select: {
            department_id: true,
            departments: { select: { status: true, group_permissions: { select: { module: true, level: true } } } },
        },
    });
    return rows.map((row) => ({
        groupId: Number(row.department_id),
        active: row.departments?.status === 'active',
        grants: Object.fromEntries((row.departments?.group_permissions || []).map((grant) => [grant.module, grant.level])),
    }));
}

/** The organisation's permission version (0 before the first grant change). */
export async function rbacVersion(organizationId, db = prisma) {
    const row = await db.rbacVersion.findUnique({ where: { organizationId: BigInt(organizationId) }, select: { version: true } });
    return row ? String(row.version) : '0';
}

/**
 * Call in the same transaction as any grant or membership change (spec §6):
 * every cached permission set of the organisation becomes stale.
 */
export async function bumpRbacVersion(db, organizationId) {
    const id = BigInt(organizationId);
    await db.rbacVersion.upsert({ where: { organizationId: id }, create: { organizationId: id, version: 1n }, update: { version: { increment: 1n } } });
}

/**
 * Effective permissions of a signed-in user: built-in baseline ∪ active group
 * grants. Cached per (organisation, user, built-in role, rbac version); every
 * grant or membership change bumps the version, so a cached set is never
 * reused after a change (one small read per call checks the version).
 */
export async function loadPermissions({ userId, organizationId, role, db = prisma, now = Date.now() }) {
    const version = await rbacVersion(organizationId, db);
    const key = `${organizationId}|${userId}|${builtInRole(role)}|${version}`;
    const hit = cache.get(key);
    if (hit && hit.at > now - CACHE_TTL_MS) return hit.value;
    const groups = await loadUserGroups({ userId, organizationId, db });
    const value = { permissions: effectivePermissions({ role, groups }), groupIds: groups.filter((g) => g.active).map((g) => g.groupId), version };
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, { at: now, value });
    return value;
}

/** Test helper. */
export function clearPermissionCache() {
    cache.clear();
}

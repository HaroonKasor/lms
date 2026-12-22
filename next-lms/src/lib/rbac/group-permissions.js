// RBAC phase 1c: group permission grants (read, full-state save), the
// membership guard for permission-carrying groups, revocation, and the
// effective-permissions view (docs/specs/rbac.md §2.2, §6, §8).
// Users WITHOUT grants are unaffected: no group carries permissions until the
// main admin saves some, and every guard below is a no-op for plain groups.
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { isDemoProtectedUser } from '@/lib/server/demo-protection';
import { BUILT_IN_BASELINE, LEVEL_SCOPES, LEVELS, MODULE_KEYS, MODULES, builtInRole } from './catalogue';
import { effectivePermissions } from './can';
import { bumpRbacVersion, rbacVersion } from './load';

const RANK = { none: 0, own: 1, all: 2 };
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function rbacError(status, code, message, details = null) {
    return Object.assign(new Error(message), { status, code, details });
}

/** The main admin is the holder of the built-in ADMIN role (owner decision 2). */
export function isMainAdmin(session) {
    return Boolean(session?.isAdmin) && builtInRole(session?.role) === 'admin';
}

export function assertMainAdmin(session) {
    if (!isMainAdmin(session)) throw rbacError(403, 'ADMIN_ONLY', 'เฉพาะผู้ดูแลระบบหลักเท่านั้น');
}

/** The module catalogue for the matrix UI (spec §7.2). */
export function catalogueView() {
    return {
        levels: [...LEVELS],
        modules: MODULE_KEYS.map((key) => ({ key, category: MODULES[key].category, levels: [...MODULES[key].levels], ownRule: MODULES[key].own })),
    };
}

/** A group by its public id (department_group_metadata.legacy_group_id). */
async function groupMeta(groupId, db) {
    if (!Number.isSafeInteger(groupId) || groupId <= 0) throw rbacError(404, 'GROUP_NOT_FOUND', 'ไม่พบกลุ่ม');
    const meta = await db.departmentGroupMetadata.findUnique({
        where: { legacyGroupId: BigInt(groupId) },
        select: { departmentId: true, organizationId: true, roleCode: true, isSystemDefault: true, department: { select: { id: true, code: true, name: true, status: true } } },
    });
    if (!meta) throw rbacError(404, 'GROUP_NOT_FOUND', 'ไม่พบกลุ่ม');
    return meta;
}

/** ADMINISTRATOR is locked; the other system groups are editable but every member is affected (spec §4). */
function systemFlags(meta) {
    const system = Boolean(meta.isSystemDefault);
    const locked = system && String(meta.roleCode || '').toUpperCase() === 'ADMIN';
    return { system, locked, wideImpact: system && !locked };
}

async function storedGrants(departmentId, db) {
    const rows = await db.groupPermission.findMany({ where: { departmentId }, select: { module: true, level: true } });
    const permissions = Object.fromEntries(MODULE_KEYS.map((key) => [key, 'off']));
    const unknownGrants = {};
    for (const row of rows) {
        if (MODULES[row.module]) permissions[row.module] = row.level;
        else unknownGrants[row.module] = row.level;
    }
    return { permissions, unknownGrants };
}

async function groupVersion(departmentId, db) {
    const row = await db.groupPermissionVersion.findUnique({ where: { departmentId }, select: { version: true } });
    return row ? row.version : 0;
}

async function memberIds(departmentId, db) {
    const rows = await db.department_users.findMany({ where: { department_id: departmentId }, select: { user_id: true } });
    return rows.map((row) => row.user_id);
}

/** GET view of one group's grants (spec §8). */
export async function readGroupPermissions(groupId, db = prisma) {
    const meta = await groupMeta(groupId, db);
    const [{ permissions, unknownGrants }, version, members] = await Promise.all([storedGrants(meta.departmentId, db), groupVersion(meta.departmentId, db), memberIds(meta.departmentId, db)]);
    return {
        group: { id: groupId, code: meta.department?.code || '', name: meta.department?.name || '', active: meta.department?.status === 'active', ...systemFlags(meta) },
        version,
        permissions,
        unknownGrants,
        memberCount: members.length,
        carriesPermissions: Object.values(permissions).some((level) => level !== 'off'),
    };
}

/** A grant change lowers access when either scope goes down (spec §6). */
function lowers(from, to) {
    const a = LEVEL_SCOPES[from] || LEVEL_SCOPES.off; const b = LEVEL_SCOPES[to] || LEVEL_SCOPES.off;
    return RANK[b.read] < RANK[a.read] || RANK[b.write] < RANK[a.write];
}

function validateBody(body, stored) {
    if (!isObject(body)) throw rbacError(400, 'INVALID_BODY', 'ข้อมูลไม่ถูกต้อง');
    for (const key of Object.keys(body)) if (!['version', 'permissions'].includes(key)) throw rbacError(400, 'UNKNOWN_FIELD', 'ส่งข้อมูลที่ไม่รองรับมาด้วย', { field: key });
    if (!Number.isSafeInteger(body.version) || body.version < 0) throw rbacError(400, 'INVALID_VERSION', 'version ต้องเป็นจำนวนเต็ม', { field: 'version' });
    if (!isObject(body.permissions)) throw rbacError(400, 'INVALID_PERMISSIONS', 'permissions ต้องเป็น object', { field: 'permissions' });
    const next = Object.fromEntries(MODULE_KEYS.map((key) => [key, 'off']));
    for (const [key, level] of Object.entries(body.permissions)) {
        if (!MODULES[key]) {
            // Grants the screen does not know are carried through unchanged (product parity).
            if (stored.unknownGrants[key] !== level) throw rbacError(400, 'UNKNOWN_MODULE', 'มีสิทธิ์ที่ระบบไม่รู้จัก', { field: key });
            continue;
        }
        if (typeof level !== 'string' || !LEVELS.includes(level)) throw rbacError(400, 'INVALID_LEVEL', 'ระดับสิทธิ์ไม่ถูกต้อง', { field: key });
        if (!MODULES[key].levels.includes(level)) throw rbacError(400, 'LEVEL_NOT_SUPPORTED', 'ส่วนนี้ไม่มีระดับสิทธิ์นี้', { field: key });
        next[key] = level;
    }
    return next;
}

/**
 * PUT: full-state save of the known modules (absent = off), optimistic
 * version, revocation and audit (spec §6). Main admin only.
 */
export async function saveGroupPermissions({ session, groupId, body, db = prisma }) {
    assertMainAdmin(session);
    const meta = await groupMeta(groupId, db);
    const flags = systemFlags(meta);
    if (flags.locked) throw rbacError(409, 'GROUP_PERMISSIONS_LOCKED', 'สิทธิ์ของกลุ่มผู้ดูแลระบบแก้ไขไม่ได้');
    const departmentId = meta.departmentId;
    const stored = await storedGrants(departmentId, db);
    const next = validateBody(body, stored);

    const outcome = await db.$transaction(async (tx) => {
        const current = await tx.groupPermissionVersion.findUnique({ where: { departmentId }, select: { version: true } });
        const currentVersion = current ? current.version : 0;
        const stale = async () => rbacError(409, 'STALE_VERSION', 'มีผู้อื่นแก้ไขสิทธิ์ของกลุ่มนี้แล้ว กรุณาโหลดล่าสุด', { version: currentVersion, permissions: (await storedGrants(departmentId, tx)).permissions });
        if (currentVersion !== body.version) throw await stale();
        if (current) {
            const claimed = await tx.groupPermissionVersion.updateMany({ where: { departmentId, version: currentVersion }, data: { version: currentVersion + 1, updatedById: BigInt(session.uid) } });
            if (claimed.count !== 1) throw await stale();
        } else {
            try {
                await tx.groupPermissionVersion.create({ data: { departmentId, version: 1, updatedById: BigInt(session.uid) } });
            } catch (error) {
                if (error?.code === 'P2002') throw await stale();
                throw error;
            }
        }
        const old = (await storedGrants(departmentId, tx)).permissions;
        const diff = MODULE_KEYS.filter((key) => old[key] !== next[key]).map((key) => ({ module: key, from: old[key], to: next[key] }));
        const off = diff.filter((change) => change.to === 'off').map((change) => change.module);
        if (off.length) await tx.groupPermission.deleteMany({ where: { departmentId, module: { in: off } } });
        for (const change of diff.filter((item) => item.to !== 'off')) {
            await tx.groupPermission.upsert({
                where: { departmentId_module: { departmentId, module: change.module } },
                create: { departmentId, organizationId: meta.organizationId, module: change.module, level: change.to, updatedById: BigInt(session.uid) },
                update: { level: change.to, updatedById: BigInt(session.uid) },
            });
        }
        const members = await memberIds(departmentId, tx);
        const lowered = meta.department?.status === 'active' && diff.some((change) => lowers(change.from, change.to));
        // Lowering ends every member's sessions; raising only refreshes caches.
        if (lowered && members.length) await tx.user.updateMany({ where: { id: { in: members } }, data: { tokenVersion: { increment: 1 } } });
        if (diff.length) await bumpRbacVersion(tx, meta.organizationId);
        return { diff, memberCount: members.length, sessionsRevoked: lowered && members.length > 0 };
    });

    await writeAdminAudit({
        organizationId: Number(meta.organizationId),
        actorUserId: session.uid,
        action: 'GROUP_PERMISSIONS_UPDATE',
        entity: 'GROUP',
        entityId: groupId,
        message: 'Updated group permissions',
        severity: outcome.sessionsRevoked ? 'warning' : 'info',
        details: { diff: outcome.diff, memberCount: outcome.memberCount, sessionsRevoked: outcome.sessionsRevoked, wideImpact: flags.wideImpact },
        request: { path: `/api/admin/groups/${groupId}/permissions`, method: 'PUT' },
    });
    return { ...(await readGroupPermissions(groupId, db)), changes: outcome.diff, sessionsRevoked: outcome.sessionsRevoked, wideImpact: flags.wideImpact };
}

/** Department ids among `ids` that carry at least one grant above off. */
async function carryingGroups(ids, db) {
    if (!ids.length) return new Set();
    const rows = await db.groupPermission.findMany({ where: { departmentId: { in: ids }, level: { not: 'off' } }, select: { departmentId: true } });
    return new Set(rows.map((row) => String(row.departmentId)));
}

/**
 * The membership guard (spec §6), called inside the membership transaction
 * with the group ids before and after. Plain groups: nothing happens. A change
 * touching a permission-carrying group needs the main admin and a non-demo
 * target; removing someone from such a group ends their sessions; any such
 * change bumps the permission version.
 */
export async function guardMembershipChange(tx, { organizationId, userId, before = [], after = [], actor }) {
    const a = new Set(before.map(String)); const b = new Set(after.map(String));
    const changed = [...new Set([...a, ...b])].filter((id) => a.has(id) !== b.has(id));
    if (!changed.length) return { carrying: false };
    const carrying = await carryingGroups(changed.map((id) => BigInt(id)), tx);
    if (!carrying.size) return { carrying: false };
    if (!isMainAdmin(actor)) throw rbacError(403, 'ADMIN_ONLY', 'เฉพาะผู้ดูแลระบบหลักเท่านั้นที่เปลี่ยนสมาชิกของกลุ่มที่มีสิทธิ์ได้');
    const target = await tx.user.findUnique({ where: { id: BigInt(userId) }, select: { id: true, username: true, email: true } });
    if (target && isDemoProtectedUser(target)) throw rbacError(403, 'DEMO_PROTECTED', 'บัญชีเดโมถูกล็อก ไม่สามารถเปลี่ยนกลุ่มที่มีสิทธิ์ได้');
    const removed = [...carrying].some((id) => a.has(id) && !b.has(id));
    if (removed) await tx.user.update({ where: { id: BigInt(userId) }, data: { tokenVersion: { increment: 1 } } });
    await bumpRbacVersion(tx, organizationId);
    return { carrying: true, sessionsRevoked: removed };
}

/**
 * A group switched active ↔ inactive (spec §6): deactivating a
 * permission-carrying group is a lowering for every member.
 */
export async function onGroupStatusChange({ groupId, wasActive, isActive, db = prisma }) {
    if (wasActive === isActive) return null;
    const meta = await db.departmentGroupMetadata.findUnique({ where: { legacyGroupId: BigInt(groupId) }, select: { departmentId: true, organizationId: true } });
    if (!meta) return null;
    const carrying = await carryingGroups([meta.departmentId], db);
    if (!carrying.size) return null;
    return db.$transaction(async (tx) => {
        let revoked = 0;
        if (wasActive && !isActive) {
            const members = await memberIds(meta.departmentId, tx);
            if (members.length) revoked = (await tx.user.updateMany({ where: { id: { in: members } }, data: { tokenVersion: { increment: 1 } } })).count;
        }
        await bumpRbacVersion(tx, meta.organizationId);
        return { revoked };
    });
}

/** GET /api/users/:id/permissions: per module, scopes and where they come from (spec §7.3). */
export async function effectivePermissionsView({ userId, organizationId, role, db = prisma }) {
    const rows = await db.department_users.findMany({
        where: { user_id: BigInt(userId), organization_id: BigInt(organizationId) },
        select: { departments: { select: { name: true, status: true, group_metadata: { select: { legacyGroupId: true } }, group_permissions: { select: { module: true, level: true } } } } },
    });
    const groups = rows.map((row) => ({
        groupId: row.departments?.group_metadata ? Number(row.departments.group_metadata.legacyGroupId) : null,
        name: row.departments?.name || '',
        active: row.departments?.status === 'active',
        grants: Object.fromEntries((row.departments?.group_permissions || []).map((grant) => [grant.module, grant.level])),
    }));
    const baseRole = builtInRole(role);
    const effective = effectivePermissions({ role: baseRole, groups });
    const baseline = BUILT_IN_BASELINE[baseRole];
    return {
        userId: Number(userId),
        role: baseRole,
        version: await rbacVersion(organizationId, db),
        modules: MODULE_KEYS.map((key) => {
            const sources = [];
            if (baseline[key].read !== 'none' || baseline[key].write !== 'none') sources.push({ type: 'baseline', role: baseRole, read: baseline[key].read, write: baseline[key].write });
            for (const group of groups) {
                const level = group.grants[key];
                if (!group.active || !level || level === 'off' || !MODULES[key].levels.includes(level)) continue;
                sources.push({ type: 'group', groupId: group.groupId, name: group.name, level });
            }
            return { key, category: MODULES[key].category, read: effective[key].read, write: effective[key].write, sources };
        }),
        inactiveGroups: groups.filter((group) => !group.active).map((group) => ({ groupId: group.groupId, name: group.name })),
    };
}

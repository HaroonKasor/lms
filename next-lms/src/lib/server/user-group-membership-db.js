import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { guardMembershipChange } from '@/lib/rbac/group-permissions';

const PREFIX = '__map__/user-groups/';
const TYPE = 'document';
const readsTables = () => String(process.env.GROUPS_SOURCE || 'tables').toLowerCase() !== 'map';
const normalize = (values) => Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || '').trim().toUpperCase()).filter(Boolean)));
const pathFor = (id) => `${PREFIX}${Number(id)}`;
const metadata = (value) => { try { return typeof value === 'string' ? JSON.parse(value) : value || {}; } catch { return {}; } };

async function readMap(db, ids, organizationId) {
    const rows = await db.learningAsset.findMany({ where: { organization_id: organizationId, assetType: TYPE, storagePath: { in: ids.map(pathFor) } }, orderBy: { id: 'desc' } });
    const result = new Map(); for (const row of rows) { const value = metadata(row.metadataJson); const userId = Number(value.userId || String(row.storagePath).replace(PREFIX, '')); if (!result.has(userId)) result.set(userId, normalize(value.groups)); } for (const id of ids) if (!result.has(id)) result.set(id, []); return result;
}
async function readTables(db, ids, organizationId) {
    const rows = await db.department_users.findMany({ where: { organization_id: organizationId, user_id: { in: ids } }, include: { departments: { include: { group_metadata: true } } } });
    const result = new Map(ids.map((id) => [id, []])); for (const row of rows) { const group = row.departments?.group_metadata; if (!group) continue; result.get(Number(row.user_id)).push(String(row.departments.code).toUpperCase()); } for (const [id, groups] of result) result.set(id, normalize(groups)); return result;
}
// Phase 7: memberships are written to the tables only (no __map__/user-groups dual-write).
// GROUPS_SOURCE=map remains a read-only rollback path: scripts/rollback-groups-to-map.mjs
// rebuilds the map rows from the tables first, so the dual-write is not needed for it.
// Only the memberships that change are written (P7-BUG-002): a delete over an empty
// index range (a brand-new user) takes an InnoDB gap lock, and parallel creates then
// deadlock on each other's insert. Kept rows also keep their joined_at.
async function writeTables(tx, organizationId, userId, after, before) { const wanted = new Set(after.map(String)); const had = new Set(before.map(String)); const drop = before.filter((id) => !wanted.has(String(id))); const add = after.filter((id) => !had.has(String(id))); if (drop.length) await tx.department_users.deleteMany({ where: { organization_id: organizationId, user_id: userId, department_id: { in: drop } } }); if (add.length) await tx.department_users.createMany({ data: add.map((departmentId) => ({ department_id: departmentId, user_id: userId, organization_id: organizationId })), skipDuplicates: true }); }

export async function getUserGroupMapByUserIds(userIds = [], organizationIdInput = null) { const ids = Array.from(new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))); if (!ids.length) return new Map(); const organizationId = organizationIdInput || await ensureDefaultOrganization(); return readsTables() ? readTables(prisma, ids, organizationId) : readMap(prisma, ids, organizationId); }
// Every membership write passes the acting session (`actor`): a change that
// touches a permission-carrying group needs the main admin, ends the removed
// member's sessions and bumps the permission version (rbac.md §6). Plain
// groups behave as before. A missing actor is a programming error.
async function currentGroupIds(tx, organizationId, userId) { const rows = await tx.department_users.findMany({ where: { organization_id: organizationId, user_id: userId, departments: { group_metadata: { isNot: null } } }, select: { department_id: true } }); return rows.map((row) => row.department_id); }
function requireActor(actor) { if (!actor || typeof actor !== 'object') throw new Error('membership change without an actor'); }
export async function setUserGroups(tx, { organizationId, userId, groups = [], actor }) { requireActor(actor); const id = Number(userId); if (!Number.isInteger(id) || id <= 0) return []; const normalized = normalize(groups); const before = await currentGroupIds(tx, organizationId, id); const after = (await tx.departmentGroupMetadata.findMany({ where: { organizationId, department: { code: { in: normalized } } }, select: { departmentId: true } })).map((row) => row.departmentId); await guardMembershipChange(tx, { organizationId, userId: id, before, after, actor }); await writeTables(tx, organizationId, id, after, before); return normalized; }
export async function deleteUserGroups(tx, { organizationId, userId, actor }) { requireActor(actor); const id = Number(userId); if (!Number.isInteger(id) || id <= 0) return; await guardMembershipChange(tx, { organizationId, userId: id, before: await currentGroupIds(tx, organizationId, id), after: [], actor }); await tx.department_users.deleteMany({ where: { organization_id: organizationId, user_id: id, departments: { group_metadata: { isNot: null } } } }); }

export async function listGroupMembers({ groupId, q = '', page = 1, pageSize = 20 }) {
    const organizationId = await ensureDefaultOrganization();
    const metadataRow = await prisma.departmentGroupMetadata.findUnique({ where: { legacyGroupId: BigInt(groupId) }, select: { departmentId: true } });
    if (!metadataRow) return { items: [], page, pageSize, total: 0 };
    const search = String(q || '').trim();
    const where = { department_id: metadataRow.departmentId, organization_id: organizationId, organization_users: { users: { deletedAt: null, purgedAt: null, ...(search ? { OR: [{ username: { contains: search } }, { email: { contains: search } }, { profile: { is: { OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }] } } }] } : {}) } } };
    const [rows, total] = await Promise.all([prisma.department_users.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { joined_at: 'desc' }, select: { joined_at: true, organization_users: { select: { users: { select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true, avatarUrl: true } } } } } } } }), prisma.department_users.count({ where })]);
    return { items: rows.map((row) => ({ id: Number(row.organization_users.users.id), username: row.organization_users.users.username, email: row.organization_users.users.email, fullName: [row.organization_users.users.profile?.firstName, row.organization_users.users.profile?.lastName].filter(Boolean).join(' ') || row.organization_users.users.username, avatar: row.organization_users.users.profile?.avatarUrl || '', joinedAt: row.joined_at })), page, pageSize, total };
}

export async function addUserToGroup({ groupCode, userId, actor }) { const organizationId = await ensureDefaultOrganization(); return prisma.$transaction(async (tx) => { const existing = await getUserGroupMapByUserIds([userId], organizationId); const groups = new Set(existing.get(Number(userId)) || []); groups.add(String(groupCode).toUpperCase()); return setUserGroups(tx, { organizationId, userId, groups: [...groups], actor }); }); }
export async function removeUserFromGroup({ groupCode, userId, actor }) { const organizationId = await ensureDefaultOrganization(); return prisma.$transaction(async (tx) => { const existing = await getUserGroupMapByUserIds([userId], organizationId); return setUserGroups(tx, { organizationId, userId, groups: (existing.get(Number(userId)) || []).filter((item) => item !== String(groupCode).toUpperCase()), actor }); }); }
export async function moveUserBetweenGroups({ fromGroupCode, toGroupCode, userId, actor }) { const organizationId = await ensureDefaultOrganization(); return prisma.$transaction(async (tx) => { const existing = await getUserGroupMapByUserIds([userId], organizationId); const groups = new Set((existing.get(Number(userId)) || []).filter((item) => item !== String(fromGroupCode).toUpperCase())); groups.add(String(toGroupCode).toUpperCase()); return setUserGroups(tx, { organizationId, userId, groups: [...groups], actor }); }); }

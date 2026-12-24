import crypto from 'crypto';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
import { checkEmail, checkPasswordPolicy, checkUsername } from '@/lib/validation/register';
import { likeLiteral } from '@/lib/server/like';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { ensureDefaultOrganization, ensureOrgUser, ensureUserRole, getUserDisplayName, listUserRoleCodes, mapRoleCodesToSessionRole } from '@/lib/server/enterprise-context';
import { isRetryableTransactionError, withDeadlockRetry } from '@/lib/server/db-retry';
import { deleteUserGroups, getUserGroupMapByUserIds, setUserGroups } from '@/lib/server/user-group-membership-db';
import { getDefaultGroupCodeByRoleFromDb, getGroupMapByCodesFromDb } from '@/lib/server/group-directory-db';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { isDemoProtectedUser } from '@/lib/server/demo-protection';
import { getUserAuthProviderMapByUserIds } from '@/lib/server/user-auth-identities';
import { createPasswordResetToken } from '@/lib/server/password-reset';
import { hasMailConfig, sendPasswordResetEmail } from '@/lib/server/mailer';
import { configuredAppOrigin } from '@/lib/server/qr-enroll';

function invitationAppOrigin() {
    try {
        const configured = new URL(String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim());
        if (!['http:', 'https:'].includes(configured.protocol) || configured.username || configured.password) return '';
        return configuredAppOrigin();
    } catch {
        return '';
    }
}

const PHONE = /^\d{8,20}$/;
const baseSelect = { id: true, username: true, email: true, emailVerified: true, status: true, createdAt: true, updatedAt: true, lastLoginAt: true, mustChangePassword: true, deletedAt: true, purgedAt: true, profile: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } };
const thaiError = (status, code, message, field) => codedError(status, code, message, field);
const groups = (value) => Array.from(new Set((Array.isArray(value) ? value : []).map((item) => String(item || '').trim().toUpperCase()).filter(Boolean)));
const role = (value) => ['ADMIN', 'INSTRUCTOR', 'LEARNER'].includes(String(value || '').toUpperCase()) ? String(value).toUpperCase() : 'LEARNER';
const status = (value, fallback = 'active') => ['active', 'inactive', 'suspended', 'pending', 'closed'].includes(String(value || '').toLowerCase()) ? String(value).toLowerCase() : fallback;
const isRole = (value) => ['ADMIN', 'INSTRUCTOR', 'LEARNER'].includes(String(value || '').toUpperCase());
const isStatus = (value) => ['active', 'inactive', 'suspended', 'pending', 'closed'].includes(String(value || '').toLowerCase());
// Avatar: only our own upload URL, or empty (QA round 4 R4-5).
const AVATAR_URL = /^\/api\/uploads\/image\?file=[A-Za-z0-9._-]{1,200}$/;
function avatarValue(value) {
    if (value === undefined) return { skip: true };
    if (value === null || value === '') return { value: null };
    if (typeof value !== 'string' || !AVATAR_URL.test(value.trim())) return { error: thaiError(400, 'INVALID_AVATAR', 'รูปโปรไฟล์ต้องเป็นไฟล์ที่อัปโหลดผ่านระบบเท่านั้น', 'avatar') };
    return { value: value.trim() };
}
// Username/email: the shared register rules, strict types (R4-4).
function identityError(username, email) {
    const bad = checkUsername(username) || checkEmail(email);
    return bad ? thaiError(400, bad.code, bad.message, bad.field) : null;
}
const isUniqueViolation = (error) => error?.code === 'P2002'; /* RBAC membership guard (phase 1c): ADMIN_ONLY / DEMO_PROTECTED */ const isGuardError = (error) => (error?.code === 'ADMIN_ONLY' || error?.code === 'DEMO_PROTECTED') && error?.status === 403;
const userExists = () => thaiError(409, 'USER_EXISTS', 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้แล้ว');
const LIST_STATUSES = new Set(['active', 'inactive', 'suspended', 'pending', 'closed', 'trash', 'all']);
const nameParts = (value) => { const values = String(value || '').trim().split(/\s+/).filter(Boolean); return { firstName: values.shift() || null, lastName: values.join(' ') || null }; };
function output(user, roleCodes = [], userGroups = [], providers = []) { const value = String(user.status || 'active').toLowerCase(); return { id: Number(user.id), username: user.username, email: user.email, fullName: getUserDisplayName(user), phone: user.profile?.phone || '', avatar: user.profile?.avatarUrl || '', role: mapRoleCodesToSessionRole(roleCodes), groups: userGroups, authProviders: providers, status: value, isActive: value === 'active', emailVerified: Boolean(user.emailVerified), createdAt: user.createdAt, lastLoginAt: user.lastLoginAt, updatedAt: user.updatedAt, mustChangePassword: Boolean(user.mustChangePassword), deletedAt: user.deletedAt ?? null }; }
async function maps(users, organizationId) { const ids = users.map((user) => user.id); const [roleRows, groupMap, providerMap] = await Promise.all([prisma.userRole.findMany({ where: { organization_id: organizationId, userId: { in: ids } }, select: { userId: true, roles: { select: { code: true } } } }), getUserGroupMapByUserIds(ids, organizationId), getUserAuthProviderMapByUserIds(ids)]); const roleMap = new Map(); for (const row of roleRows) { const list = roleMap.get(String(row.userId)) || []; list.push(String(row.roles?.code || '').toUpperCase()); roleMap.set(String(row.userId), list); } return { roleMap, groupMap, providerMap }; }
async function isLastAdmin(userId, organizationId) { const roles = await listUserRoleCodes(userId, organizationId); if (!roles.includes('ADMIN')) return false; return (await prisma.userRole.count({ where: { organization_id: organizationId, roles: { code: 'ADMIN' }, organization_users: { users: { deletedAt: null, purgedAt: null, status: 'active' } } } })) <= 1; }
async function resolveGroups(selected, roleCode) { if (selected !== null) return selected; return [await getDefaultGroupCodeByRoleFromDb(roleCode)]; }
async function audit(session, organizationId, action, entityId, details, method) { await writeAdminAudit({ organizationId, actorUserId: session.uid, actorUsername: session.user?.username || '', actorEmail: session.user?.email || '', action, entity: 'USER', entityId, message: `Admin ${action.toLowerCase()} user`, severity: action === 'DELETE' ? 'warning' : 'info', details, request: { path: '/api/users', method } }); }

export async function GET(request) {
    const { response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const query = new URL(request.url).searchParams; const page = parsePositiveInt(query.get('page'), { fallback: 1, max: 10000 }); const pageSize = parsePositiveInt(query.get('pageSize'), { fallback: 25, max: 100 });
    if (page.error || pageSize.error) return thaiError(400, 'INVALID_PAGINATION', 'รูปแบบหน้าข้อมูลไม่ถูกต้อง');
    if (query.get('status') && !LIST_STATUSES.has(String(query.get('status')).toLowerCase())) return thaiError(400, 'INVALID_STATUS', 'สถานะบัญชีไม่ถูกต้อง', 'status');
    const requestedStatus = query.get('status')?.toLowerCase(); const trash = requestedStatus === 'trash'; const q = String(query.get('q') || '').trim().slice(0, 100); const literal = likeLiteral(q); const roleFilter = String(query.get('role') || '').trim().toUpperCase(); if (roleFilter && !isRole(roleFilter)) return thaiError(400, 'INVALID_ROLE', 'บทบาทผู้ใช้ไม่ถูกต้อง', 'role'); /* unknown role filter (QA round 5 R5-11) */ const groupFilter = String(query.get('group') || query.get('groupCode') || '').trim().toUpperCase(); const organizationId = await ensureDefaultOrganization();
    const group = groupFilter ? (await getGroupMapByCodesFromDb([groupFilter])).get(groupFilter) : null;
    const activeWhere = { deletedAt: null, purgedAt: null, ...(requestedStatus && requestedStatus !== 'all' ? { status: status(requestedStatus) } : {}), ...(q ? { OR: [{ username: { contains: literal } }, { email: { contains: literal } }, { profile: { is: { OR: [{ firstName: { contains: literal } }, { lastName: { contains: literal } }] } } }] } : {}) };
    const organizationFilter = (roleFilter || groupFilter) ? { organization_users: { some: { organization_id: organizationId, ...(roleFilter ? { user_roles: { some: { roles: { code: roleFilter } } } } : {}), ...(groupFilter && group ? { department_users: { some: { departments: { group_metadata: { is: { legacyGroupId: BigInt(group.id) } } } } } } : {}) } } } : {};
    const where = trash ? { deletedAt: { not: null }, purgedAt: null } : { ...activeWhere, ...(groupFilter && !group ? { id: -1 } : organizationFilter) };
    const paged = [...query.keys()].length > 0;
    const [candidates, total] = await Promise.all([prisma.user.findMany({ where, select: baseSelect, orderBy: { id: 'asc' }, ...(paged ? { skip: (page.value - 1) * pageSize.value, take: pageSize.value } : {}) }), paged ? prisma.user.count({ where }) : Promise.resolve(0)]);
    const lookup = await maps(candidates, organizationId);
    const items = candidates.map((user) => output(user, lookup.roleMap.get(String(user.id)) || [], lookup.groupMap.get(Number(user.id)) || [], lookup.providerMap.get(Number(user.id)) || []));
    // Legacy UI uses a bare array. Querying any paging/filter option receives the paged contract.
    if (![...query.keys()].length) return NextResponse.json(items);
    return NextResponse.json({ items, page: page.value, pageSize: pageSize.value, total });
}

export async function POST(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response; const parsed = await readJsonBody(request); if (parsed.response) return parsed.response; const body = parsed.data || {};
    const identity = identityError(body.username, body.email); if (identity) return identity;
    const avatar = avatarValue(body.avatar); if (avatar.error) return avatar.error;
    const username = String(body.username || '').trim(); const email = String(body.email || '').trim().toLowerCase(); const invite = Boolean(body.sendInvitation || body.invite); const password = String(body.password || ''); const phone = String(body.phone || '').replace(/\D/g, ''); const roleCode = role(body.role); const requestedGroups = Array.isArray(body.selectedGroups) ? groups(body.selectedGroups) : null;
    if (!username || !email || (!password && !invite)) return thaiError(400, 'REQUIRED_FIELDS', 'กรุณากรอกชื่อผู้ใช้ อีเมล และรหัสผ่านหรือส่งคำเชิญ'); if (!invite) { if (typeof body.password !== 'string') return thaiError(400, 'INVALID_PASSWORD', 'รหัสผ่านต้องเป็นข้อความ', 'password'); const policy = checkPasswordPolicy(password); if (policy) return thaiError(400, policy.code, policy.message, policy.field); } if (phone && !PHONE.test(phone)) return thaiError(400, 'INVALID_PHONE', 'เบอร์โทรต้องเป็นตัวเลข 8–20 หลัก', 'phone');
    if (body.role !== undefined && !isRole(body.role)) return thaiError(400, 'INVALID_ROLE', 'บทบาทผู้ใช้ไม่ถูกต้อง', 'role'); if (body.status !== undefined && !isStatus(body.status)) return thaiError(400, 'INVALID_STATUS', 'สถานะบัญชีไม่ถูกต้อง', 'status');
    const invitationOrigin = invite ? invitationAppOrigin() : null;
    if (invite && !invitationOrigin) return thaiError(503, 'INTERNAL_ERROR', 'ไม่สามารถส่งคำเชิญได้ เนื่องจากยังไม่ได้ตั้งค่า URL ของระบบ');
    const existing = await prisma.user.findFirst({ where: { OR: [{ username }, { email }] }, select: { id: true } }); if (existing) return thaiError(409, 'USER_EXISTS', 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้แล้ว');
    const organizationId = await ensureDefaultOrganization(); const assigned = await resolveGroups(requestedGroups, roleCode); const names = nameParts(body.fullName || username); const passwordHash = await hashPassword(invite ? crypto.randomBytes(32).toString('base64url') : password);
    let user;
    try { /* P7-BUG-002: parallel creates retry InnoDB deadlocks, then answer a coded 409, never a 500. */ user = await withDeadlockRetry(() => prisma.$transaction(async (tx) => { const created = await tx.user.create({ data: { username, email, passwordHash, passwordSetAt: invite ? null : new Date(), emailVerified: true, status: status(body.status), mustChangePassword: Boolean(body.mustChangePassword || invite), profile: { create: { ...names, phone: phone || null, avatarUrl: avatar.skip ? null : avatar.value } }, }, select: baseSelect }); await ensureOrgUser(tx, { organizationId, userId: created.id }); await ensureUserRole(tx, { organizationId, userId: created.id, roleCode }); await setUserGroups(tx, { organizationId, userId: created.id, groups: assigned, actor: session }); return created; })); } catch (error) { if (isUniqueViolation(error)) return userExists(); if (isGuardError(error)) return thaiError(error.status, error.code, error.message); if (isRetryableTransactionError(error)) return thaiError(409, 'USER_CREATE_BUSY', 'มีการสร้างผู้ใช้พร้อมกันจำนวนมาก กรุณาลองใหม่อีกครั้ง'); throw error; }
    let invitationSent = false; if (invite && hasMailConfig()) { try { const token = await createPasswordResetToken({ userId: user.id, ttlMinutes: 30 }); await sendPasswordResetEmail({ to: user.email, name: user.username, resetUrl: `${invitationOrigin}/reset-password?token=${encodeURIComponent(token.token)}`, ttlMinutes: 30 }); invitationSent = true; } catch { /* account creation remains successful; audit captures intent */ } }
    await audit(session, organizationId, 'CREATE', user.id, { roleCode, groups: assigned, invited: invite, invitationSent }, 'POST'); return NextResponse.json({ success: true, invitationSent, user: output(user, [roleCode], assigned) });
}

export async function PUT(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response; const id = Number(new URL(request.url).searchParams.get('id')); if (!Number.isInteger(id) || id < 1) return thaiError(400, 'INVALID_USER_ID', 'รหัสผู้ใช้ไม่ถูกต้อง'); const parsed = await readJsonBody(request); if (parsed.response) return parsed.response; const body = parsed.data || {}; const organizationId = await ensureDefaultOrganization(); const target = await prisma.user.findUnique({ where: { id }, select: baseSelect }); if (!target || target.deletedAt || target.purgedAt) return thaiError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้');
    const currentRoles = await listUserRoleCodes(id, organizationId); if (isDemoProtectedUser(target)) return thaiError(403, 'DEMO_PROTECTED', 'บัญชีเดโมถูกล็อก ไม่สามารถแก้ไขได้'); if (body.role !== undefined && !isRole(body.role)) return thaiError(400, 'INVALID_ROLE', 'บทบาทผู้ใช้ไม่ถูกต้อง', 'role'); if (body.status !== undefined && !isStatus(body.status)) return thaiError(400, 'INVALID_STATUS', 'สถานะบัญชีไม่ถูกต้อง', 'status'); const requestedStatus = body.status === undefined && body.isActive === undefined ? target.status : status(body.status ?? (body.isActive ? 'active' : 'inactive'), target.status); const requestedRole = body.role === undefined ? (currentRoles[0] || 'LEARNER') : role(body.role); if (target.status === 'closed' && requestedStatus !== 'closed') return thaiError(409, 'CLOSED_REOPEN_REQUIRES_ROUTE', 'บัญชีที่ปิดอยู่ต้องเปิดใช้งานผ่านคำสั่งเปิดบัญชีโดยเฉพาะ');
    if (id === Number(session.uid) && requestedStatus !== 'active') return thaiError(400, 'CANNOT_SUSPEND_SELF', 'ไม่สามารถระงับบัญชีของตนเอง'); if (id === Number(session.uid) && !requestedRole.includes('ADMIN')) return thaiError(400, 'CANNOT_DEMOTE_SELF', 'ไม่สามารถลดสิทธิ์ผู้ดูแลของตนเอง'); if ((requestedStatus !== 'active' || requestedRole !== 'ADMIN') && await isLastAdmin(id, organizationId)) return thaiError(400, 'LAST_ADMIN', 'ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อยหนึ่งคน');
    const phoneGiven = Object.prototype.hasOwnProperty.call(body, 'phone'); const avatarGiven = Object.prototype.hasOwnProperty.call(body, 'avatar'); const phone = phoneGiven ? String(body.phone || '').replace(/\D/g, '') : target.profile?.phone; if (phone && !PHONE.test(phone)) return thaiError(400, 'INVALID_PHONE', 'เบอร์โทรต้องเป็นตัวเลข 8–20 หลัก', 'phone'); if (body.username !== undefined || body.email !== undefined) { const bad = identityError(body.username === undefined ? target.username : body.username, body.email === undefined ? target.email : body.email); if (bad) return bad; } const avatar = avatarValue(body.avatar); if (avatar.error) return avatar.error; const email = body.email === undefined ? target.email : String(body.email).trim().toLowerCase(); const username = body.username === undefined ? target.username : String(body.username).trim(); if (!username || !email) return thaiError(400, 'REQUIRED_FIELDS', 'กรุณากรอกชื่อผู้ใช้และอีเมล'); const clash = await prisma.user.findFirst({ where: { id: { not: id }, OR: [{ username }, { email }] }, select: { id: true } }); if (clash) return userExists(); const roleChanged = body.role !== undefined && !currentRoles.includes(requestedRole); const statusChanged = requestedStatus !== target.status; const assigned = await resolveGroups(Array.isArray(body.selectedGroups) ? groups(body.selectedGroups) : null, requestedRole); const names = body.fullName === undefined ? { firstName: target.profile?.firstName || null, lastName: target.profile?.lastName || null } : nameParts(body.fullName || username);
    let user;
    try { user = await prisma.$transaction(async (tx) => { const updated = await tx.user.update({ where: { id }, data: { username, email, status: requestedStatus, mustChangePassword: body.mustChangePassword === undefined ? target.mustChangePassword : Boolean(body.mustChangePassword), /* A role or status change ends the target's sessions (R4-3). */ ...(roleChanged || statusChanged ? { tokenVersion: { increment: 1 } } : {}) }, select: baseSelect }); await tx.userProfile.upsert({ where: { userId: id }, update: { ...names, ...(phoneGiven ? { phone: phone || null } : {}), ...(avatarGiven ? { avatarUrl: avatar.value } : {}) }, create: { userId: id, ...names, phone: phone || null, avatarUrl: avatarGiven ? avatar.value : null } }); if (body.role !== undefined) { await tx.userRole.deleteMany({ where: { userId: id, organization_id: organizationId } }); await ensureUserRole(tx, { organizationId, userId: id, roleCode: requestedRole }); } if (Array.isArray(body.selectedGroups)) await setUserGroups(tx, { organizationId, userId: id, groups: assigned, actor: session }); return tx.user.findUnique({ where: { id }, select: baseSelect }); }); } catch (error) { if (isUniqueViolation(error)) return userExists(); if (isGuardError(error)) return thaiError(error.status, error.code, error.message); throw error; }
    const currentGroups = (await getUserGroupMapByUserIds([id], organizationId)).get(id) || assigned; await audit(session, organizationId, 'UPDATE', id, { roleCode: requestedRole, groups: currentGroups, status: requestedStatus, mustChangePassword: user.mustChangePassword }, 'PUT'); return NextResponse.json({ success: true, user: output(user, body.role === undefined ? currentRoles : [requestedRole], currentGroups) });
}

export async function PATCH(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response; const id = Number(new URL(request.url).searchParams.get('id')); if (!Number.isInteger(id) || id < 1) return thaiError(400, 'INVALID_USER_ID', 'รหัสผู้ใช้ไม่ถูกต้อง'); const parsed = await readJsonBody(request); if (parsed.response) return parsed.response; const policy = checkPasswordPolicy(parsed.data?.password); if (policy) return thaiError(400, policy.code, policy.message, policy.field); const target = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, email: true, deletedAt: true, purgedAt: true } }); if (!target || target.deletedAt || target.purgedAt) return thaiError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้'); if (isDemoProtectedUser(target)) return thaiError(403, 'DEMO_PROTECTED', 'บัญชีเดโมถูกล็อก ไม่สามารถแก้ไขได้'); await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(parsed.data.password), passwordSetAt: new Date(), mustChangePassword: Boolean(parsed.data?.mustChangePassword), tokenVersion: { increment: 1 } } }); /* ends the target's sessions, like a self-change (R4-3) */ const organizationId = await ensureDefaultOrganization(); await audit(session, organizationId, 'PASSWORD_RESET', id, { mustChangePassword: Boolean(parsed.data?.mustChangePassword) }, 'PATCH'); return NextResponse.json({ success: true });
}

export async function DELETE(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response; const id = Number(new URL(request.url).searchParams.get('id')); if (!Number.isInteger(id) || id < 1) return thaiError(400, 'INVALID_USER_ID', 'รหัสผู้ใช้ไม่ถูกต้อง'); if (id === Number(session.uid)) return thaiError(400, 'CANNOT_DELETE_SELF', 'ไม่สามารถลบบัญชีของตนเอง'); const target = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, email: true, status: true, deletedAt: true, purgedAt: true } }); if (!target || target.deletedAt || target.purgedAt) return thaiError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้'); if (isDemoProtectedUser(target)) return thaiError(403, 'DEMO_PROTECTED', 'บัญชีเดโมถูกล็อก ไม่สามารถลบได้'); const organizationId = await ensureDefaultOrganization(); if (await isLastAdmin(id, organizationId)) return thaiError(400, 'LAST_ADMIN', 'ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อยหนึ่งคน'); try { await prisma.$transaction(async (tx) => { await deleteUserGroups(tx, { organizationId, userId: id, actor: session }); await tx.user.update({ where: { id }, data: { deletedAt: new Date(), deletedById: session.uid, status: 'suspended', tokenVersion: { increment: 1 } } }); }); } catch (error) { if (isGuardError(error)) return thaiError(error.status, error.code, error.message); throw error; } await audit(session, organizationId, 'DELETE', id, {}, 'DELETE'); return NextResponse.json({ success: true });
}

import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { ensureDefaultOrganization, getUserDisplayName, listUserRoleCodes, mapRoleCodesToSessionRole } from '@/lib/server/enterprise-context';
import { getUserGroupMapByUserIds } from '@/lib/server/user-group-membership-db';

export async function GET(request, { params }) {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id < 1) return codedError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้');
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, email: true, emailVerified: true, status: true, createdAt: true, updatedAt: true, lastLoginAt: true, mustChangePassword: true, deletedAt: true, profile: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true, bio: true, organization: true, position: true } } } });
    if (!user) return codedError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้');
    const organizationId = await ensureDefaultOrganization();
    const [roleCodes, groupMap, enrollmentCount] = await Promise.all([listUserRoleCodes(id, organizationId), getUserGroupMapByUserIds([id], organizationId), prisma.enrollment.count({ where: { userId: id } })]);
    return NextResponse.json({ user: { id: Number(user.id), username: user.username, email: user.email, profile: { fullName: getUserDisplayName(user), phone: user.profile?.phone || '', avatar: user.profile?.avatarUrl || '', bio: user.profile?.bio || '', organization: user.profile?.organization || '', position: user.profile?.position || '' }, role: mapRoleCodesToSessionRole(roleCodes), roles: roleCodes, groups: groupMap.get(id) || [], status: user.status, emailVerified: user.emailVerified, createdAt: user.createdAt, updatedAt: user.updatedAt, lastLoginAt: user.lastLoginAt, mustChangePassword: user.mustChangePassword, deletedAt: user.deletedAt, hasLearningHistory: enrollmentCount > 0 } });
}

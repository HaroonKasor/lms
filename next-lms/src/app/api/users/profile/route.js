import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import {
    ensureDefaultOrganization,
    getUserDisplayName,
    listUserRoleCodes,
    mapRoleCodesToSessionRole,
} from '@/lib/server/enterprise-context';

/**
 * GET /api/users/profile?userId=1&username=administrator
 * Returns profile + learning stats for the current user.
 */
export async function GET(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { searchParams } = new URL(request.url);
        const userIdParam = searchParams.get('userId');
        const username = searchParams.get('username');

        const numericId = Number(userIdParam);
        const hasNumericId = Number.isInteger(numericId) && numericId > 0;
        let where;
        if (session.isAdmin) {
            where = hasNumericId
                ? { OR: [{ id: numericId }, ...(username ? [{ username }] : [])] }
                : { username: username || session.user.username };
        } else {
            const currentUsername = String(session.user.username || '').toLowerCase();
            const currentEmail = String(session.user.email || '').toLowerCase();
            const conflictingId = searchParams.getAll('userId').some((id) =>
                id !== '' && (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || String(Number(id)) !== String(session.uid)));
            const conflictingUsername = searchParams.getAll('username').some((value) => {
                const requested = value.trim().toLowerCase();
                return value !== '' && requested !== currentUsername && requested !== currentEmail;
            });
            if (conflictingId || conflictingUsername) {
                return codedError(403, 'FORBIDDEN', 'คุณสามารถดูได้เฉพาะโปรไฟล์ของตนเอง');
            }
            where = { id: session.uid };
        }

        const user = await prisma.user.findFirst({
            where,
            select: {
                id: true, username: true, email: true, status: true, lastLoginAt: true,
                profile: { select: { firstName: true, lastName: true, avatarUrl: true } },
            },
        });

        if (!user) {
            return codedError(404, 'NOT_FOUND', 'ไม่พบผู้ใช้');
        }

        const roleCodes = await listUserRoleCodes(user.id, organizationId);
        const [enrolledCourses, completedCourses, certificates, firstRole, firstEnrollment] = await Promise.all([
            prisma.enrollment.count({ where: { userId: user.id } }),
            prisma.enrollment.count({ where: { userId: user.id, status: 'completed' } }),
            prisma.certificate.count({
                where: {
                    status: 'issued',
                    enrollment: { userId: user.id },
                },
            }),
            prisma.userRole.findFirst({
                where: { userId: user.id },
                orderBy: { createdAt: 'asc' },
                select: { createdAt: true },
            }),
            prisma.enrollment.findFirst({
                where: { userId: user.id },
                orderBy: { enrolledAt: 'asc' },
                select: { enrolledAt: true },
            }),
        ]);

        return NextResponse.json({
            id: user.id,
            username: user.username,
            email: user.email,
            fullName: getUserDisplayName(user) || user.username,
            avatar: user?.profile?.avatarUrl || '',
            role: mapRoleCodesToSessionRole(roleCodes),
            isActive: String(user.status || '').toLowerCase() === 'active',
            createdAt: firstRole?.createdAt || firstEnrollment?.enrolledAt || user.lastLoginAt || null,
            enrolledCourses,
            completedCourses,
            certificates,
        });
    } catch (err) {
        console.error('[users/profile] failed', { name: err?.name, code: err?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

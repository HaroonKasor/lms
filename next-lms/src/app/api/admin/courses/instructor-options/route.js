import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { authoringRequest, respondAuthoringError } from '@/lib/course-authoring/route-utils';
import { getUserDisplayName } from '@/lib/server/enterprise-context';

const USER_SELECT = { id: true, username: true, profile: { select: { firstName: true, lastName: true } } };
const option = (user) => ({ id: Number(user.id), displayName: getUserDisplayName(user) || `User ${user.id}` });

/**
 * GET /api/admin/courses/instructor-options — who can be named a course's
 * instructor (4b item 6). Admins: every active instructor and admin in the
 * organization. Instructors: themselves. Ids and display names only.
 */
export async function GET(request) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        if (!context.session.isAdmin) {
            const self = await prisma.user.findFirst({
                where: { id: context.session.uid, status: 'active', deletedAt: null },
                select: USER_SELECT,
            });
            return NextResponse.json({ items: self ? [option(self)] : [] });
        }
        const users = await prisma.user.findMany({
            where: {
                status: 'active',
                deletedAt: null,
                organization_users: {
                    some: {
                        organization_id: context.organizationId,
                        user_roles: { some: { roles: { code: { in: ['INSTRUCTOR', 'ADMIN'] } } } },
                    },
                },
            },
            select: USER_SELECT,
            orderBy: { id: 'asc' },
            take: 500,
        });
        return NextResponse.json({ items: users.map(option) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

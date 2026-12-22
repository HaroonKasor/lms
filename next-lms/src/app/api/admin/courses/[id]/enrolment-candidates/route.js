import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { authoringError } from '@/lib/course-authoring/rules';
import { authoringRequest, managedCourse, respondAuthoringError } from '@/lib/course-authoring/route-utils';
import { LEARNER_STATUSES, learnerStatus } from '@/lib/course-authoring/learner-status';
import { listGroupsFromDb } from '@/lib/server/group-directory-db';
import { getUserGroupMapByUserIds } from '@/lib/server/user-group-membership-db';
import { likeLiteral } from '@/lib/server/like';

const ID = /^\d{1,15}$/;
const SCAN_LIMIT = 5000;

function boundedPositiveInt(value, fallback, maximum) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, maximum);
}

/**
 * GET /api/admin/courses/:id/enrolment-candidates?q&groupId&state&page&pageSize
 * The enrolment page source (4c item 10): active organization users with
 * their groups and their enrolment state in this course. state is a learner
 * status or "none" (not enrolled). Ids, names and usernames only (no email).
 */
export async function GET(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id } = await params;
        if (!ID.test(String(id || ''))) throw authoringError('COURSE_NOT_FOUND', 'Course not found.');
        const course = await managedCourse(id, context.organizationId, context.session);
        const { searchParams } = new URL(request.url);
        const page = boundedPositiveInt(searchParams.get('page'), 1, 1_000_000);
        const pageSize = boundedPositiveInt(searchParams.get('pageSize'), 25, 100);
        const q = String(searchParams.get('q') || '').trim();
        const state = String(searchParams.get('state') || '').trim().toLowerCase();
        const groupParam = searchParams.get('groupId');
        if (q.length > 100) throw authoringError('INVALID_QUERY', 'Search must be at most 100 characters.', 'q');
        if (state && state !== 'none' && !LEARNER_STATUSES.includes(state)) throw authoringError('INVALID_QUERY', 'Unknown state.', 'state');
        if (groupParam !== null && !ID.test(groupParam)) throw authoringError('INVALID_QUERY', 'groupId must be a number.', 'groupId');

        const literal = q ? likeLiteral(q) : null;
        const users = await prisma.user.findMany({
            where: {
                status: 'active',
                deletedAt: null,
                organization_users: { some: { organization_id: context.organizationId } },
                ...(literal ? {
                    OR: [
                        { username: { contains: literal } },
                        { profile: { firstName: { contains: literal } } },
                        { profile: { lastName: { contains: literal } } },
                    ],
                } : {}),
            },
            select: { id: true, username: true, profile: { select: { firstName: true, lastName: true } } },
            orderBy: { id: 'asc' },
            take: SCAN_LIMIT,
        });
        const userIds = users.map((user) => Number(user.id));
        const [{ groups }, membership, enrollments] = await Promise.all([
            listGroupsFromDb(),
            getUserGroupMapByUserIds(userIds, context.organizationId),
            userIds.length
                ? prisma.enrollment.findMany({
                    where: { courseId: course.id, userId: { in: userIds } },
                    select: { id: true, userId: true, status: true, cohort_id: true, startedAt: true, progressPercent: true },
                })
                : [],
        ]);
        const groupByCode = new Map(groups.map((group) => [String(group.code).toUpperCase(), { id: Number(group.id), name: String(group.name || group.code) }]));
        const enrollmentByUser = new Map(enrollments.map((row) => [Number(row.userId), row]));
        const wantedGroupId = groupParam === null ? null : Number(groupParam);

        const rows = users.map((user) => {
            const codes = membership.get(Number(user.id)) || [];
            const userGroups = codes.map((code) => groupByCode.get(String(code).toUpperCase())).filter(Boolean);
            const enrollment = enrollmentByUser.get(Number(user.id)) || null;
            return {
                userId: Number(user.id),
                username: user.username || '',
                displayName: [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ') || user.username || `User ${user.id}`,
                groups: userGroups,
                enrollment: enrollment
                    ? { id: Number(enrollment.id), status: learnerStatus(enrollment), roundId: enrollment.cohort_id ? Number(enrollment.cohort_id) : null }
                    : null,
            };
        }).filter((row) => (wantedGroupId === null || row.groups.some((group) => group.id === wantedGroupId))
            && (!state || (state === 'none' ? row.enrollment === null : row.enrollment?.status === state)));

        return NextResponse.json({
            page,
            pageSize,
            total: rows.length,
            truncated: users.length === SCAN_LIMIT,
            items: rows.slice((page - 1) * pageSize, page * pageSize),
        });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { authoringError } from '@/lib/course-authoring/rules';
import { authoringRequest, managedCourse, respondAuthoringError } from '@/lib/course-authoring/route-utils';
import { likeLiteral } from '@/lib/server/like';
import { learnerStatus } from '@/lib/course-authoring/learner-status';

const ID = /^\d{1,15}$/;
const USER_SELECT = { select: { id: true, username: true, profile: { select: { firstName: true, lastName: true } } } };

// Learner status → enrolment rows (4c item 3: pending / rejected / cancelled
// were reported as "not_started").
const STATUS_WHERE = {
    pending: { status: 'pending' },
    rejected: { status: 'rejected' },
    cancelled: { status: 'cancelled' },
    suspended: { status: 'suspended' },
    completed: { status: 'completed' },
    failed: { status: 'dropped' },
    learning: { OR: [{ status: 'in_progress' }, { status: 'enrolled', OR: [{ startedAt: { not: null } }, { progressPercent: { gt: 0 } }] }] },
    not_started: { status: 'enrolled', startedAt: null, progressPercent: 0 },
};

/**
 * GET /api/admin/courses/:id/rounds/:roundId/learners?page&pageSize&q&status
 * A paginated, poll-friendly view of learners in a round, with each learner's
 * best submitted score for the round's exam set and the course pre/post-tests.
 */
export async function GET(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id, roundId } = await params;
        if (!ID.test(String(id || ''))) throw authoringError('COURSE_NOT_FOUND', 'Course not found.');
        if (!ID.test(String(roundId || ''))) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        const course = await managedCourse(id, context.organizationId, context.session);
        const round = await prisma.cohorts.findFirst({ where: { id: Number(roundId), course_id: course.id } });
        if (!round) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        const { searchParams } = new URL(request.url);
        const page = boundedPositiveInt(searchParams.get('page'), 1, 1_000_000);
        const pageSize = boundedPositiveInt(searchParams.get('pageSize'), 25, 100);
        const q = String(searchParams.get('q') || '').trim();
        const status = String(searchParams.get('status') || '').trim().toLowerCase();
        if (q.length > 100) throw authoringError('INVALID_QUERY', 'Search must be at most 100 characters.', 'q');
        if (status && !STATUS_WHERE[status]) throw authoringError('INVALID_QUERY', 'Unknown learner status.', 'status');

        const and = [{ cohort_id: round.id }];
        if (status) and.push(STATUS_WHERE[status]);
        if (q) {
            const literal = likeLiteral(q);
            and.push({
                organization_users: {
                    users: {
                        OR: [
                            { username: { contains: literal } },
                            { profile: { firstName: { contains: literal } } },
                            { profile: { lastName: { contains: literal } } },
                        ],
                    },
                },
            });
        }
        const where = { AND: and };
        const [total, rows] = await Promise.all([
            prisma.enrollment.count({ where }),
            prisma.enrollment.findMany({
                where,
                skip: (page - 1) * pageSize,
                take: pageSize,
                orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
                select: {
                    id: true, userId: true, status: true, statusReason: true, progressPercent: true, startedAt: true, lastActivityAt: true,
                    organization_users: { select: { users: USER_SELECT } },
                },
            }),
        ]);

        const examSets = {
            exam: positiveId(round.examConfig?.examSetId),
            preTest: positiveId(course.preTestConfig?.examSetId),
            postTest: positiveId(course.postTestConfig?.examSetId),
        };
        const quizIds = [...new Set(Object.values(examSets).filter(Boolean))];
        const best = new Map();
        if (rows.length && quizIds.length) {
            const scores = await prisma.quizAttempt.groupBy({
                by: ['enrollmentId', 'quizId'],
                where: { enrollmentId: { in: rows.map((row) => row.id) }, quizId: { in: quizIds }, submittedAt: { not: null } },
                _max: { score: true },
            });
            for (const row of scores) best.set(`${row.enrollmentId}:${row.quizId}`, row._max.score === null ? null : Number(row._max.score));
        }
        const scoreOf = (enrollmentId, quizId) => (quizId ? (best.get(`${enrollmentId}:${quizId}`) ?? null) : null);

        return NextResponse.json({
            page,
            pageSize,
            total,
            learners: rows.map((row) => ({
                enrollmentId: Number(row.id),
                userId: Number(row.userId),
                status: learnerStatus(row),
                statusReason: row.statusReason ?? null,
                progress: Number(row.progressPercent || 0),
                lastActivityAt: row.lastActivityAt,
                scores: {
                    exam: scoreOf(row.id, examSets.exam),
                    preTest: scoreOf(row.id, examSets.preTest),
                    postTest: scoreOf(row.id, examSets.postTest),
                },
                user: {
                    username: row.organization_users?.users?.username || '',
                    name: [row.organization_users?.users?.profile?.firstName, row.organization_users?.users?.profile?.lastName]
                        .filter(Boolean).join(' '),
                },
            })),
        });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

function positiveId(value) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
}

function boundedPositiveInt(value, fallback, maximum) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, maximum);
}

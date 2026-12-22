import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { prepareCourseData } from '@/lib/course-authoring/service';
import { authoringError } from '@/lib/course-authoring/rules';
import { likeLiteral } from '@/lib/server/like';
import {
    authoringRequest,
    mapAuthoringCourse,
    replaceCourseRelations,
    respondAuthoringError,
    validateCourseBasics,
    validateCourseBinding,
    validateExamSetReferences,
} from '@/lib/course-authoring/route-utils';

const COURSE_INCLUDE = {
    categories: true,
    course_instructors: true,
    course_prerequisites_course_prerequisites_course_id_organization_idTocourses: true,
    cohorts: true,
};

const SORTS = {
    newest: [{ id: 'desc' }],
    oldest: [{ id: 'asc' }],
    title: [{ title: 'asc' }, { id: 'asc' }],
};
// enrollmentCount: every request except cancelled/rejected; learnerCount: seated or finished learners.
const LEARNER_STATUSES = ['enrolled', 'in_progress', 'completed'];

function boundedPositiveInt(value, fallback, maximum) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, maximum);
}

/**
 * Lists courses visible to the current administrator or owning instructor.
 * GET ?q&status=active|inactive&type=MEDIA|EXAM|CLASSROOM|TINCAN&category&sort=newest|oldest|title&page&pageSize
 */
export async function GET(request) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const where = { organization_id: context.organizationId };
        if (!context.session.isAdmin) where.createdById = context.session.uid;
        // Server-side filters and paging (4b item 7). Without ?page the old
        // shape (every course, newest first) is kept, now with counts.
        const { searchParams } = new URL(request.url);
        const q = String(searchParams.get('q') || '').trim();
        const status = searchParams.get('status');
        const type = searchParams.get('type');
        const category = searchParams.get('category') ?? searchParams.get('categoryId');
        const sort = searchParams.get('sort') || 'newest';
        if (q.length > 100) throw authoringError('INVALID_QUERY', 'Search must be at most 100 characters.', 'q');
        if (status !== null && !['active', 'inactive'].includes(status)) throw authoringError('INVALID_QUERY', 'status must be active or inactive.', 'status');
        if (type !== null && !['MEDIA', 'EXAM', 'CLASSROOM', 'TINCAN'].includes(String(type).toUpperCase())) throw authoringError('INVALID_QUERY', 'Unknown course type.', 'type');
        if (category !== null && !/^\d{1,15}$/.test(category)) throw authoringError('INVALID_QUERY', 'category must be a number.', 'category');
        if (!SORTS[sort]) throw authoringError('INVALID_QUERY', 'Unknown sort.', 'sort');
        if (q) where.OR = [{ title: { contains: likeLiteral(q) } }, { courseCode: { contains: likeLiteral(q) } }];
        if (status !== null) where.authoringStatus = status;
        if (type !== null) where.authoringType = String(type).toUpperCase();
        if (category !== null) where.categoryId = Number(category);
        const paged = searchParams.has('page') || searchParams.has('pageSize');
        const page = boundedPositiveInt(searchParams.get('page'), 1, 1_000_000);
        const pageSize = boundedPositiveInt(searchParams.get('pageSize'), 25, 100);
        const [total, courses] = await Promise.all([
            paged ? prisma.course.count({ where }) : null,
            prisma.course.findMany({ where, include: COURSE_INCLUDE, orderBy: SORTS[sort], ...(paged ? { skip: (page - 1) * pageSize, take: pageSize } : {}) }),
        ]);
        const counts = courses.length
            ? await prisma.enrollment.groupBy({ by: ['courseId', 'status'], where: { courseId: { in: courses.map((course) => course.id) } }, _count: { _all: true } })
            : [];
        const tally = new Map();
        for (const row of counts) {
            const entry = tally.get(String(row.courseId)) || { enrollmentCount: 0, learnerCount: 0 };
            if (!['cancelled', 'rejected'].includes(row.status)) entry.enrollmentCount += row._count._all;
            if (LEARNER_STATUSES.includes(row.status)) entry.learnerCount += row._count._all;
            tally.set(String(row.courseId), entry);
        }
        const items = courses.map((course) => ({ ...mapAuthoringCourse(course), ...(tally.get(String(course.id)) || { enrollmentCount: 0, learnerCount: 0 }) }));
        return NextResponse.json(paged ? { courses: items, page, pageSize, total } : { courses: items });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Creates either a complete authored course or a step-one draft. */
export async function POST(request) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        const draft = Boolean(context.body.saveDraft);
        const basics = await validateCourseBasics(context.body, context.organizationId);
        const existingCode = await prisma.course.findFirst({
            where: { organization_id: context.organizationId, courseCode: basics.courseCode },
            select: { id: true },
        });
        if (existingCode) {
            const error = new Error('Course code is already in use.');
            error.code = 'COURSE_CODE_EXISTS';
            error.field = 'courseCode';
            throw error;
        }
        const data = prepareCourseData(context.body, null, { draft });
        await validateCourseBinding(data, context.session);
        await validateExamSetReferences([data.preTestConfig, data.postTestConfig], context);
        const course = await prisma.$transaction(async (tx) => {
            const created = await tx.course.create({
                data: {
                    ...basics,
                    ...data,
                    // Required scalar; missing it made every create a 500 (4b blocker).
                    organization_id: context.organizationId,
                    createdById: context.session.uid,
                    publishStatus: data.authoringStatus === 'active' ? 'published' : 'draft',
                    visibility: data.authoringVisibility === 'public' ? 'public' : 'private',
                    requiresApproval: data.authoringApproval === 'admin',
                },
                include: COURSE_INCLUDE,
            });
            await replaceCourseRelations(tx, created, context.body, context.organizationId, { draft });
            return tx.course.findUnique({ where: { id: created.id }, include: COURSE_INCLUDE });
        });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: draft ? 'SAVE_DRAFT' : 'CREATE',
            entity: 'COURSE',
            entityId: course.id,
            message: draft ? 'Saved course draft' : 'Created course',
        });
        return NextResponse.json({ course: mapAuthoringCourse(course) }, { status: 201 });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

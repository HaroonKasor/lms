import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { assertNoEnrollments, prepareCourseData } from '@/lib/course-authoring/service';
import { authoringError } from '@/lib/course-authoring/rules';
import {
    authoringRequest,
    managedCourse,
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

/** Reads one authored course. */
export async function GET(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id } = await params;
        const course = await managedCourse(id, context.organizationId, context.session, COURSE_INCLUDE);
        return NextResponse.json({ course: mapAuthoringCourse(course) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Applies a partial course update; omitted keys stay unchanged. */
export async function PATCH(request, { params }) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        const { id } = await params;
        const existing = await managedCourse(id, context.organizationId, context.session, COURSE_INCLUDE);
        const data = prepareCourseData(context.body, existing, { draft: Boolean(context.body.saveDraft) });
        await validateCourseBinding(data, context.session);
        if (context.body.preTest !== undefined || context.body.postTest !== undefined) {
            await validateExamSetReferences([data.preTestConfig, data.postTestConfig], context);
        }
        if (['courseCode', 'title', 'titleEn', 'categoryId'].some((key) => context.body[key] !== undefined)) {
            const basics = await validateCourseBasics({
                courseCode: context.body.courseCode ?? existing.courseCode,
                title: context.body.title ?? existing.title,
                titleEn: context.body.titleEn ?? existing.titleEn,
                categoryId: context.body.categoryId ?? existing.categoryId,
            }, context.organizationId);
            Object.assign(data, basics);
            if (basics.courseCode !== existing.courseCode) {
                const duplicate = await prisma.course.findFirst({
                    where: {
                        organization_id: context.organizationId,
                        courseCode: basics.courseCode,
                        id: { not: existing.id },
                    },
                    select: { id: true },
                });
                if (duplicate) throw authoringError('COURSE_CODE_EXISTS', 'Course code is already in use.', 'courseCode');
            }
        }
        if (data.authoringStatus !== undefined) data.publishStatus = data.authoringStatus === 'active' ? 'published' : 'draft';
        if (data.authoringVisibility !== undefined) data.visibility = data.authoringVisibility === 'public' ? 'public' : 'private';
        if (data.authoringApproval !== undefined) data.requiresApproval = data.authoringApproval === 'admin';
        const course = await prisma.$transaction(async (tx) => {
            await tx.course.update({ where: { id: existing.id }, data });
            await replaceCourseRelations(tx, existing, context.body, context.organizationId, { draft: Boolean(context.body.saveDraft) });
            return tx.course.findUnique({ where: { id: existing.id }, include: COURSE_INCLUDE });
        });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'UPDATE',
            entity: 'COURSE',
            entityId: existing.id,
            message: 'Updated course',
        });
        return NextResponse.json({ course: mapAuthoringCourse(course) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Deletes a course only when no enrolment exists in any round. */
export async function DELETE(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id } = await params;
        const course = await managedCourse(id, context.organizationId, context.session);
        // Same rule as rounds (QA round 4 R4-10): only cancelled enrolments may
        // remain. A cancelled one that still holds a certificate blocks too,
        // because the certificate would cascade away with it.
        const blocking = { courseId: course.id, OR: [{ status: { not: 'cancelled' } }, { certificates: { isNot: null } }] };
        assertNoEnrollments(await prisma.enrollment.count({ where: blocking }), 'course');
        // Questionnaire answers are kept (their course FK is RESTRICT).
        if (await prisma.questionnaireResponse.count({ where: { courseId: course.id } }) > 0) {
            throw authoringError('COURSE_HAS_RESPONSES', 'หลักสูตรนี้มีคำตอบแบบสอบถามแล้ว จึงลบไม่ได้');
        }
        // enrollments.course_id is required and cascades, so cancelled rows
        // cannot be detached: they are deleted in the same transaction and
        // archived as a snapshot in the audit entry below.
        const archived = await prisma.$transaction(async (tx) => {
            assertNoEnrollments(await tx.enrollment.count({ where: blocking }), 'course');
            const cancelled = await tx.enrollment.findMany({
                where: { courseId: course.id, status: 'cancelled' },
                select: { id: true, userId: true, cohort_id: true, enrolledAt: true, statusReason: true },
                orderBy: { id: 'asc' },
            });
            await tx.enrollment.deleteMany({ where: { courseId: course.id, status: 'cancelled' } });
            await tx.course.delete({ where: { id: course.id } });
            return cancelled;
        });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'DELETE',
            entity: 'COURSE',
            entityId: course.id,
            message: 'Deleted course',
            details: {
                cancelledEnrolmentsDeleted: archived.length,
                cancelledEnrolments: archived.slice(0, 500).map((row) => ({
                    id: Number(row.id),
                    userId: Number(row.userId),
                    roundId: row.cohort_id == null ? null : Number(row.cohort_id),
                    enrolledAt: row.enrolledAt,
                    statusReason: row.statusReason || null,
                })),
            },
        });
        return NextResponse.json({ success: true });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

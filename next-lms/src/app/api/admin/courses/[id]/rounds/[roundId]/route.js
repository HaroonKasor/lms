import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { assertNoEnrollments, prepareRoundData } from '@/lib/course-authoring/service';
import { authoringError } from '@/lib/course-authoring/rules';
import {
    authoringRequest,
    managedCourse,
    respondAuthoringError,
    validateExamSetReferences, withSeatsTaken } from '@/lib/course-authoring/route-utils';

async function managedRound(params, context) {
    const { id, roundId } = await params;
    const course = await managedCourse(id, context.organizationId, context.session);
    const round = await prisma.cohorts.findFirst({ where: { id: Number(roundId), course_id: course.id } });
    if (!round) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
    return { course, round };
}

/** Reads a course round. */
export async function GET(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { round } = await managedRound(params, context);
        return NextResponse.json({ round: await withSeatsTaken(round) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Updates a round while respecting the EXAM exam-set lock. */
export async function PATCH(request, { params }) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        const { course, round } = await managedRound(params, context);
        const attempts = round.examConfig?.examSetId
            ? await prisma.quizAttempt.findMany({
                where: {
                    quizId: Number(round.examConfig.examSetId),
                    enrollments: { cohort_id: round.id },
                },
                select: { startedAt: true, submittedAt: true },
            })
            : [];
        const data = prepareRoundData(context.body, course, round, attempts);
        if (context.body.exam !== undefined) await validateExamSetReferences([data.examConfig], context);
        const updated = await prisma.cohorts.update({ where: { id: round.id }, data });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'UPDATE',
            entity: 'ROUND',
            entityId: round.id,
            message: 'Updated course round',
        });
        return NextResponse.json({ round: updated });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Deletes an empty round. */
export async function DELETE(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { round } = await managedRound(params, context);
        // Cancelled enrolments do not block deletion (4c item 6): they are
        // detached from the round (cohort_id cleared) in the same transaction.
        const count = await prisma.enrollment.count({ where: { cohort_id: round.id, status: { not: 'cancelled' } } });
        assertNoEnrollments(count, 'round');
        await prisma.$transaction(async (tx) => {
            await tx.enrollment.updateMany({ where: { cohort_id: round.id, status: 'cancelled' }, data: { cohort_id: null } });
            await tx.cohorts.delete({ where: { id: round.id } });
        });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'DELETE',
            entity: 'ROUND',
            entityId: round.id,
            message: 'Deleted course round',
        });
        return NextResponse.json({ success: true });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

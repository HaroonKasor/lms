import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { prepareRoundData } from '@/lib/course-authoring/service';
import {
    authoringRequest,
    managedCourse,
    respondAuthoringError,
    validateExamSetReferences, withSeatsTaken } from '@/lib/course-authoring/route-utils';

/** Lists rounds belonging to one manageable course. */
export async function GET(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id } = await params;
        const course = await managedCourse(id, context.organizationId, context.session);
        const rounds = await prisma.cohorts.findMany({ where: { course_id: course.id }, orderBy: { id: 'desc' } });
        return NextResponse.json({ rounds: await withSeatsTaken(rounds) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

/** Creates a round using course policy defaults where fields are omitted. */
export async function POST(request, { params }) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        const { id } = await params;
        const course = await managedCourse(id, context.organizationId, context.session);
        const data = prepareRoundData(context.body, course);
        await validateExamSetReferences([data.examConfig], context);
        const duplicate = await prisma.cohorts.findFirst({ where: { course_id: course.id, code: data.code }, select: { id: true } });
        if (duplicate) {
            const error = new Error('Round code is already in use for this course.');
            error.code = 'ROUND_CODE_EXISTS';
            error.field = 'code';
            throw error;
        }
        const round = await prisma.cohorts.create({ data: { ...data, course_id: course.id, organization_id: context.organizationId } });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'CREATE',
            entity: 'ROUND',
            entityId: round.id,
            message: 'Created course round',
        });
        return NextResponse.json({ round }, { status: 201 });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

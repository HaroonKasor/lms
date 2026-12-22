import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { decideCertificateRequest } from '@/lib/course-authoring/certificates';
import { authoringRequest, respondAuthoringError } from '@/lib/course-authoring/route-utils';
import { authoringError } from '@/lib/course-authoring/rules';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { plainReason } from '@/lib/server/plain-text';

const CERTIFICATE_REQUEST_SELECT = {
    id: true,
    status: true,
    createdAt: true,
    enrollment: {
        select: {
            id: true,
            userId: true,
            completedAt: true,
            courses: { select: { id: true, title: true, courseCode: true } },
            organization_users: {
                select: {
                    users: { select: { id: true, username: true, profile: { select: { firstName: true, lastName: true } } } },
                },
            },
        },
    },
};

/** Lists the admin certificate approval queue. */
export async function GET(request) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        if (!context.session.isAdmin) throw authoringError('COURSE_FORBIDDEN', 'Only administrators can approve certificates.');
        const { searchParams } = new URL(request.url);
        const page = boundedPositiveInt(searchParams.get('page'), 1, 1_000_000);
        const pageSize = boundedPositiveInt(searchParams.get('pageSize'), 25, 100);
        const where = { status: 'pending', enrollment: { organization_id: context.organizationId } };
        const [total, requests] = await Promise.all([
            prisma.certificateRequest.count({ where }),
            prisma.certificateRequest.findMany({
                where,
                // Allowlist (4c HIGH): the old include returned whole user rows
                // (passwordHash, email, tokenVersion …). Display fields only.
                select: CERTIFICATE_REQUEST_SELECT,
                orderBy: { createdAt: 'asc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
        ]);
        return NextResponse.json({ page, pageSize, total, requests });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

function boundedPositiveInt(value, fallback, maximum) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, maximum);
}

/** Approves or rejects one certificate request. */
export async function PATCH(request) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        if (!context.session.isAdmin) throw authoringError('COURSE_FORBIDDEN', 'Only administrators can approve certificates.');
        const decision = String(context.body.decision || '').toLowerCase();
        // Optional reason (4c item 4), stored on the request and audited.
        // Plain text, control characters stripped, ≤ 500 (QA round 3 N14).
        const parsedReason = plainReason(context.body.reason);
        if (parsedReason.error) throw authoringError('INVALID_REASON', 'Reason must be text of at most 500 characters.', 'reason');
        const reason = parsedReason.value;
        const ids = context.body.requestIds === undefined
            ? [Number(context.body.requestId)]
            : Array.from(new Set((Array.isArray(context.body.requestIds) ? context.body.requestIds : []).map(Number)));
        if (ids.length === 0 || ids.length > 200 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
            throw authoringError('INVALID_CERTIFICATE_REQUEST_IDS', 'Provide one to 200 certificate request IDs.', 'requestIds');
        }
        const requestRows = await prisma.certificateRequest.findMany({
            where: { id: { in: ids }, enrollment: { organization_id: context.organizationId } },
        });
        if (requestRows.length !== ids.length) {
            throw authoringError('CERTIFICATE_REQUEST_NOT_FOUND', 'Certificate request not found.', 'requestIds');
        }
        const updated = await prisma.$transaction(async (tx) => {
            const decided = await Promise.all(requestRows.map((row) => decideCertificateRequest(tx, row, decision, context.session.uid)));
            for (const row of decided) await tx.$executeRaw`UPDATE certificate_requests SET decision_reason = ${reason} WHERE id = ${row.id}`;
            return decided.map((row) => ({ ...row, reason }));
        });
        await Promise.all(updated.map((row) => writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: row.status === 'approved' ? 'APPROVE' : 'REJECT',
            entity: 'CERTIFICATE_REQUEST',
            entityId: row.id,
            message: `Certificate request ${row.status}`,
            details: { reason, enrollmentId: Number(row.enrollmentId) },
        })));
        return NextResponse.json(context.body.requestIds === undefined
            ? { request: updated[0] }
            : { requests: updated });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

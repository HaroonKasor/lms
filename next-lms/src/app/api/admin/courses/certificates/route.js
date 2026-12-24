import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { decideCertificateRequest } from '@/lib/course-authoring/certificates';
import { authoringRequest } from '@/lib/course-authoring/route-utils';
import { codedError } from '@/lib/server/api-errors';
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
        if (!context.session.isAdmin) return codedError(403, 'COURSE_FORBIDDEN', 'เฉพาะผู้ดูแลระบบเท่านั้นที่อนุมัติใบรับรองได้');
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
        return certificateRequestError(error);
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
        if (!context.session.isAdmin) return codedError(403, 'COURSE_FORBIDDEN', 'เฉพาะผู้ดูแลระบบเท่านั้นที่อนุมัติใบรับรองได้');
        const decision = typeof context.body.decision === 'string' ? context.body.decision.toLowerCase() : '';
        // Optional reason (4c item 4), stored on the request and audited.
        // Plain text, control characters stripped, ≤ 500 (QA round 3 N14).
        const parsedReason = plainReason(context.body.reason);
        if (parsedReason.error) return codedError(400, 'INVALID_REASON', 'เหตุผลต้องเป็นข้อความความยาวไม่เกิน 500 ตัวอักษร', 'reason');
        const reason = parsedReason.value;
        const rawIds = context.body.requestIds === undefined ? [context.body.requestId] : context.body.requestIds;
        if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 200 || rawIds.some((id) => !isCertificateRequestId(id))) {
            return codedError(400, 'INVALID_CERTIFICATE_REQUEST_IDS', 'กรุณาระบุรหัสคำขอใบรับรอง 1–200 รายการ', 'requestIds');
        }
        const ids = [...new Set(rawIds.map(Number))];
        const requestRows = await prisma.certificateRequest.findMany({
            where: { id: { in: ids }, enrollment: { organization_id: context.organizationId } },
            select: { id: true, status: true },
            orderBy: { id: 'asc' },
        });
        if (requestRows.length !== ids.length) {
            return codedError(404, 'CERTIFICATE_REQUEST_NOT_FOUND', 'ไม่พบคำขอใบรับรอง', 'requestIds');
        }
        const updated = await prisma.$transaction(async (tx) => {
            // Claim requests in the same order across batches to avoid deadlocks.
            const decided = [];
            for (const row of requestRows) {
                const result = await decideCertificateRequest(tx, row, decision, context.session.uid);
                await tx.$executeRaw`UPDATE certificate_requests SET decision_reason = ${reason} WHERE id = ${result.id}`;
                decided.push(result);
            }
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
        return certificateRequestError(error);
    }
}

function isCertificateRequestId(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return false;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0;
}

function certificateRequestError(error) {
    switch (error?.code) {
        case 'P2025':
        case 'CERTIFICATE_REQUEST_NOT_FOUND':
            return codedError(404, 'CERTIFICATE_REQUEST_NOT_FOUND', 'ไม่พบคำขอใบรับรอง');
        case 'P2003':
            return codedError(404, 'NOT_FOUND', 'ไม่พบข้อมูลที่เกี่ยวข้องกับคำขอใบรับรอง');
        case 'CERTIFICATE_REQUEST_DECIDED':
            return codedError(409, 'CERTIFICATE_REQUEST_DECIDED', 'คำขอใบรับรองนี้ได้รับการพิจารณาแล้ว');
        case 'INVALID_CERTIFICATE_DECISION':
            return codedError(400, 'INVALID_CERTIFICATE_DECISION', 'ผลการพิจารณาต้องเป็นอนุมัติหรือปฏิเสธ', 'decision');
        default:
            console.error('[admin/courses/certificates] request failed', { name: error?.name, code: error?.code });
            return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดในระบบ');
    }
}

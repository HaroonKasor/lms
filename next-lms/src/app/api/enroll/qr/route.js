import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { enrollInAuthoringRound, listAuthoringRoundChoices } from '@/lib/course-authoring/service';
import { enrollFromCourseQr, isSameOriginRequest, verifyEnrolQrToken, QR_TOKEN_MAX } from '@/lib/server/qr-enroll';

// An existing enrolment in one of these makes a repeat confirm a no-op success.
const ACTIVE_STATUSES = ['enrolled', 'in_progress', 'pending', 'completed'];
const INVALID_TOKEN_MESSAGE = 'คิวอาร์โค้ดนี้หมดอายุหรือไม่ถูกต้อง กรุณาขอคิวอาร์ใหม่จากผู้ดูแล';

// Enrolment refusals from the round rules → Thai text (codes as in api-errors.md).
const ROUND_ERRORS = {
    ROUND_NOT_FOUND: [400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE],
    ROUND_FULL: [409, 'ROUND_FULL', 'รอบเรียนเต็มแล้ว'],
    REGISTRATION_CLOSED: [409, 'REGISTRATION_CLOSED', 'ปิดรับสมัครแล้ว'],
    ROUND_INACTIVE: [409, 'ROUND_INACTIVE', 'รอบเรียนนี้ไม่เปิดให้ลงทะเบียน'],
    COURSE_INACTIVE: [409, 'COURSE_INACTIVE', 'หลักสูตรนี้ไม่เปิดให้ลงทะเบียน'],
    USER_INACTIVE: [403, 'USER_INACTIVE', 'บัญชีผู้ใช้ยังไม่เปิดใช้งาน'],
    GROUP_RESTRICTED: [403, 'GROUP_RESTRICTED', 'คุณไม่มีสิทธิ์ลงทะเบียนรอบเรียนนี้'],
    PREREQUISITES_MISSING: [409, 'PREREQUISITES_MISSING', 'กรุณาเรียนหลักสูตรที่กำหนดให้ครบก่อนลงทะเบียน'],
    ENROLLMENT_SUSPENDED: [403, 'ENROLLMENT_SUSPENDED', 'การลงทะเบียนของคุณถูกระงับ'],
    ENROLLMENT_REJECTED: [409, 'ENROLLMENT_REJECTED', 'คำขอลงทะเบียนนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลเพื่อขอเปิดสิทธิ์ใหม่'],
    ENROLLMENT_BUSY: [409, 'ENROLLMENT_BUSY', 'มีผู้ลงทะเบียนพร้อมกันจำนวนมาก กรุณาลองใหม่อีกครั้ง'],
};

// Course-level token refusals (lower-case reasons from the legacy rules).
const COURSE_ERRORS = {
    course_not_found: [400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE],
    invalid_section: [400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE],
    missing_prerequisites: [409, 'PREREQUISITES_MISSING', 'กรุณาเรียนหลักสูตรที่กำหนดให้ครบก่อนลงทะเบียน'],
    course_register_not_open: [409, 'REGISTRATION_CLOSED', 'ยังไม่ถึงเวลาเปิดรับสมัคร'],
    course_register_closed: [409, 'REGISTRATION_CLOSED', 'ปิดรับสมัครแล้ว'],
    section_register_not_open: [409, 'REGISTRATION_CLOSED', 'ยังไม่ถึงเวลาเปิดรับสมัคร'],
    section_register_closed: [409, 'REGISTRATION_CLOSED', 'ปิดรับสมัครแล้ว'],
    section_expired: [409, 'LEARN_WINDOW_EXPIRED', 'หมดระยะเวลาเรียนแล้ว'],
    forbidden_by_role: [403, 'GROUP_RESTRICTED', 'คุณไม่มีสิทธิ์ลงทะเบียนหลักสูตรนี้'],
    section_full: [409, 'ROUND_FULL', 'รอบเรียนเต็มแล้ว'],
    course_full: [409, 'ROUND_FULL', 'หลักสูตรนี้เต็มแล้ว'],
    enrollment_not_available: [409, 'INVALID_ENROLLMENT_STATUS', 'คุณลงทะเบียนหลักสูตรนี้ผ่านคิวอาร์ไม่ได้ กรุณาติดต่อผู้ดูแล'],
};

function refusal([status, code, message]) {
    return codedError(status, code, message);
}

function redirectTo({ courseId, pending, sectionId }) {
    if (pending) return `/courses/${courseId}?${new URLSearchParams({ pendingApproval: '1', fromQr: '1' })}`;
    const params = new URLSearchParams({ launch: '1' });
    if (sectionId) params.set('sectionId', String(sectionId));
    params.set('fromQr', '1');
    return `/courses/${courseId}/learn?${params}`;
}

async function auditQrEnrollment({ organizationId, userId, courseId, cohortId, enrollmentId, request }) {
    await writeAdminAudit({
        organizationId,
        actorUserId: userId,
        action: 'QR_ENROLL',
        entity: 'ENROLLMENT',
        entityId: enrollmentId,
        message: 'Learner enrolled from QR confirmation',
        details: { courseId, roundId: cohortId || null },
        request: { path: '/api/enroll/qr', method: request.method },
    }).catch(() => console.error('[api/enroll/qr] audit write failed'));
}

/**
 * POST /api/enroll/qr { token } — enrol the signed-in caller from a QR token.
 * Same-origin only (Origin / Sec-Fetch-Site), JSON only, idempotent: a second
 * call for an existing enrolment answers 200 with alreadyEnrolled: true.
 * Contract: docs/specs/phase2-learner.md.
 */
export async function POST(request) {
    if (!isSameOriginRequest(request)) return codedError(403, 'CROSS_SITE_REQUEST', 'คำขอนี้ต้องมาจากหน้าเว็บของ GoSkillUp');
    const { session, response } = await requireSession(request);
    if (response) return response;
    const rate = takeRateLimitToken({ key: `qr-enroll:${session.uid}`, windowMs: 10 * 60 * 1000, maxAttempts: 20 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ลองบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const { data: body, response: invalidBody } = await readJsonBody(request);
    if (invalidBody) return invalidBody.status === 413 ? invalidBody : codedError(invalidBody.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token || token.length > QR_TOKEN_MAX) return codedError(400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE, 'token');

    try {
        const payload = await verifyEnrolQrToken(token);
        if (!payload) return codedError(400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE, 'token');
        const organizationId = await ensureDefaultOrganization();
        const userId = Number(session.uid);

        // A course QR that does not lock a legacy section must not silently
        // allocate a learner to an arbitrary authoring round. The learner
        // chooses one of this course's rounds; the service repeats ownership,
        // capacity, window, group and prerequisite checks at mutation time.
        let selectedCohortId = null;
        if (payload.kind === 'qr-enroll' && !payload.sectionId) {
            const rounds = await listAuthoringRoundChoices({
                prisma,
                organizationId,
                userId,
                courseId: payload.courseId,
            });
            if (rounds.length > 0) {
                if (body.cohortId === undefined || body.cohortId === null || body.cohortId === '') {
                    return NextResponse.json({
                        error: { code: 'ROUND_REQUIRED', message: 'กรุณาเลือกรอบเรียนก่อนลงทะเบียน' },
                        rounds,
                    }, { status: 409 });
                }
                const requestedCohortId = body.cohortId;
                if (!Number.isSafeInteger(requestedCohortId) || requestedCohortId <= 0
                    || !rounds.some((round) => Number(round.id) === requestedCohortId)) {
                    return codedError(400, 'INVALID_ROUND', 'รอบเรียนไม่ถูกต้องสำหรับหลักสูตรนี้', 'cohortId');
                }
                selectedCohortId = requestedCohortId;
            }
        }

        const targetCohortId = payload.kind === 'round-qr-enroll' ? payload.cohortId : selectedCohortId;
        if (targetCohortId) {
            // The signed round must belong to the signed course.
            const round = await prisma.cohorts.findFirst({
                where: { id: targetCohortId, course_id: payload.courseId, organization_id: organizationId },
                select: { id: true },
            });
            if (!round) return codedError(400, 'INVALID_QR_TOKEN', INVALID_TOKEN_MESSAGE, 'token');
            const existing = await prisma.enrollment.findUnique({
                where: { userId_courseId_organization_id: { userId, courseId: payload.courseId, organization_id: organizationId } },
                select: { id: true, status: true },
            });
            if (existing?.status === 'suspended') return refusal(ROUND_ERRORS.ENROLLMENT_SUSPENDED);
            if (existing && ACTIVE_STATUSES.includes(existing.status)) {
                const pending = existing.status === 'pending';
                return NextResponse.json({
                    ok: true, alreadyEnrolled: true, status: pending ? 'pending' : 'enrolled',
                    courseId: payload.courseId, enrollmentId: Number(existing.id),
                    redirectTo: redirectTo({ courseId: payload.courseId, pending }),
                });
            }
            try {
                const result = await enrollInAuthoringRound({ prisma, organizationId, userId, courseId: payload.courseId, cohortId: targetCohortId });
                await auditQrEnrollment({ organizationId, userId, courseId: payload.courseId, cohortId: targetCohortId, enrollmentId: Number(result.enrollment.id), request });
                return NextResponse.json({
                    ok: true, alreadyEnrolled: false, status: result.pending ? 'pending' : 'enrolled',
                    courseId: payload.courseId, enrollmentId: Number(result.enrollment.id),
                    redirectTo: redirectTo({ courseId: payload.courseId, pending: result.pending }),
                });
            } catch (error) {
                const known = ROUND_ERRORS[error?.code];
                if (known) return refusal(known);
                if (error?.code === 'ALREADY_ENROLLED' || error?.code === 'P2002' || error?.code === 'P2034') {
                    // Lost a race with a parallel confirm: report the existing row.
                    const row = await prisma.enrollment.findUnique({
                        where: { userId_courseId_organization_id: { userId, courseId: payload.courseId, organization_id: organizationId } },
                        select: { id: true, status: true },
                    });
                    if (row && ACTIVE_STATUSES.includes(row.status)) {
                        const pending = row.status === 'pending';
                        return NextResponse.json({ ok: true, alreadyEnrolled: true, status: pending ? 'pending' : 'enrolled', courseId: payload.courseId, enrollmentId: Number(row.id), redirectTo: redirectTo({ courseId: payload.courseId, pending }) });
                    }
                }
                if (error?.code === 'ALREADY_ENROLLED') return codedError(409, 'ALREADY_ENROLLED', 'คุณลงทะเบียนหลักสูตรนี้แล้ว');
                if (error?.code && /^[A-Z_]+$/.test(error.code)) return codedError(409, error.code, 'ลงทะเบียนไม่ได้ในขณะนี้');
                throw error;
            }
        }

        const result = await enrollFromCourseQr({ session, organizationId, courseId: payload.courseId, sectionId: payload.sectionId });
        if (result.error) return refusal(COURSE_ERRORS[result.error] || [409, 'ENROLLMENT_UNAVAILABLE', 'ลงทะเบียนไม่ได้ในขณะนี้']);
        const pending = result.status === 'pending';
        if (!result.alreadyEnrolled) {
            await auditQrEnrollment({ organizationId, userId, courseId: result.courseId, cohortId: null, enrollmentId: result.enrollmentId, request });
        }
        return NextResponse.json({
            ok: true, alreadyEnrolled: result.alreadyEnrolled, status: result.status,
            courseId: result.courseId, enrollmentId: result.enrollmentId,
            redirectTo: redirectTo({ courseId: result.courseId, pending, sectionId: result.sectionId }),
        });
    } catch (error) {
        console.error('[api/enroll/qr] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

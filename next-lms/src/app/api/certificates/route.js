import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import {
    ensureDefaultOrganization,
    getUserDisplayName,
    resolveUserId,
} from '@/lib/server/enterprise-context';
import { createNotification } from '@/lib/server/notifications';
import { generateCertificateVerifyCode } from '@/lib/certificates/verification-code';
import { isHeldByQuestionnaire } from '@/lib/certificates/access';
import { codedError } from '@/lib/server/api-errors';

const QUESTIONNAIRE_REQUIRED_WHERE = { enabled: true, requiredForCertificate: true, deletedAt: null };

const QUESTIONNAIRE_GATE_SELECT = { id: true, enabled: true, requiredForCertificate: true, deletedAt: true };

// Learners see only their own request state and the course label. In
// particular, the decision-maker relation is deliberately absent.
const CERTIFICATE_REQUEST_SELECT = {
    status: true,
    createdAt: true,
    decisionReason: true,
    enrollment: { select: { courseId: true, courses: { select: { title: true } } } },
};

// Allowlist for every certificate this route returns (no user rows, no
// whole course rows).
const CERTIFICATE_SELECT = {
    id: true,
    enrollmentId: true,
    learningPathId: true,
    userId: true,
    verifyCode: true,
    recipientName: true,
    issuedAt: true,
    status: true,
    enrollment: {
        select: {
            userId: true,
            courseId: true,
            questionnaireResponses: { select: { questionnaireId: true } },
            courses: { select: { title: true, questionnaire: { select: QUESTIONNAIRE_GATE_SELECT } } },
        },
    },
    learningPath: {
        select: {
            id: true,
            title: true,
            learning_path_courses: {
                select: { courses: { select: { id: true, title: true } } },
                orderBy: { order_no: 'asc' },
            },
        },
    },
};

const toId = (value) => (value === null || value === undefined ? null : Number(value));

function mapCertificate(certificate) {
    const path = certificate.learningPath || null;
    const isPath = Boolean(certificate.learningPathId);
    return {
        id: toId(certificate.id),
        kind: isPath ? 'path' : 'course',
        enrollmentId: toId(certificate.enrollmentId),
        learningPathId: toId(certificate.learningPathId),
        verifyCode: certificate.verifyCode,
        certificateNo: certificate.verifyCode,
        recipientName: certificate.recipientName,
        issuedAt: certificate.issuedAt,
        status: certificate.status,
        courseName: (isPath ? path?.title : certificate.enrollment?.courses?.title) || '',
        pathName: isPath ? path?.title || '' : null,
        userId: toId(certificate.userId ?? certificate.enrollment?.userId),
        courseId: isPath ? null : toId(certificate.enrollment?.courseId),
        learningPath: isPath && path
            ? {
                id: toId(path.id),
                title: path.title || '',
                courses: (path.learning_path_courses || [])
                    .map((row) => row.courses)
                    .filter(Boolean)
                    .map((course) => ({ id: toId(course.id), title: course.title || '' })),
            }
            : null,
    };
}

function heldItem({ courseName, courseId, userId }) {
    return { id: null, courseName: courseName || '', courseId: toId(courseId), userId: toId(userId), status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED' };
}

function mapCertificateRequest(request) {
    const courseId = toId(request?.enrollment?.courseId);
    const courseName = String(request?.enrollment?.courses?.title || '').trim();
    if (request?.status === 'rejected') {
        return { status: 'rejected', reasonCode: 'APPROVAL_REJECTED', courseId, courseName, reason: String(request.decisionReason || '').trim() || null };
    }
    return { status: 'pending', reasonCode: 'APPROVAL_REQUIRED', courseId, courseName, requestedAt: request?.createdAt || null };
}

/**
 * GET - The caller's issued course and path certificates, plus course
 * certificates held by a required questionnaire (status 'pending',
 * reasonCode QUESTIONNAIRE_REQUIRED). Admins may pass ?userId=.
 */
export async function GET(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { searchParams } = new URL(request.url);
        const requestedUserKey = searchParams.get('userId');
        let userId = session.uid;

        if (session.isAdmin && requestedUserKey) {
            userId = await resolveUserId(requestedUserKey);
        } else if (!session.isAdmin && requestedUserKey) {
            const requestedUserId = await resolveUserId(requestedUserKey);
            if (requestedUserId && requestedUserId !== session.uid) {
                return codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์ดูใบประกาศของผู้ใช้อื่น');
            }
        }

        if (!userId) return NextResponse.json([]);

        const [certificates, questionnairePending, certificateRequests] = await Promise.all([prisma.certificate.findMany({
            where: {
                status: 'issued',
                OR: [
                    // Course certificates (and path certificates the old issuer
                    // anchored to an enrolment) belong to the enrolment's learner.
                    { enrollment: { userId, organization_id: organizationId } },
                    // Path certificates have no enrolment: the holder column.
                    { userId, learningPathId: { not: null }, learningPath: { organization_id: organizationId } },
                ],
            },
            select: CERTIFICATE_SELECT,
            orderBy: { issuedAt: 'desc' },
        }), prisma.enrollment.findMany({
            where: {
                userId,
                organization_id: organizationId,
                status: 'completed',
                certificates: null,
                courses: { questionnaire: QUESTIONNAIRE_REQUIRED_WHERE },
            },
            select: {
                courseId: true,
                userId: true,
                courses: { select: { title: true, questionnaireId: true } },
                questionnaireResponses: { select: { questionnaireId: true } },
            },
        }), prisma.certificateRequest.findMany({
            where: { status: { in: ['pending', 'rejected'] }, enrollment: { userId, organization_id: organizationId } },
            select: CERTIFICATE_REQUEST_SELECT,
            orderBy: { createdAt: 'desc' },
        })]);

        const issued = [];
        const held = [];
        for (const certificate of certificates) {
            if (isHeldByQuestionnaire(certificate)) {
                held.push(heldItem({ courseName: certificate.enrollment?.courses?.title, courseId: certificate.enrollment?.courseId, userId: certificate.enrollment?.userId }));
            } else {
                issued.push(mapCertificate(certificate));
            }
        }
        const notYetIssued = questionnairePending
            .filter((enrollment) => !enrollment.questionnaireResponses.some((answer) => String(answer.questionnaireId) === String(enrollment.courses?.questionnaireId)))
            .map((enrollment) => heldItem({ courseName: enrollment.courses?.title, courseId: enrollment.courseId, userId: enrollment.userId }));

        return NextResponse.json([...issued, ...held, ...notYetIssued, ...certificateRequests.map(mapCertificateRequest)]);
    } catch (err) {
        console.error('[certificates/GET] failed', { name: err?.name, code: err?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

/**
 * POST - Manually issue a certificate (admin)
 */
export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;
        const courseId = parseInt(body.courseId, 10);
        const userId = await resolveUserId(body.userId);
        const recipientName = String(body.recipientName || '').trim();

        if (!userId || !courseId) {
            return NextResponse.json({ error: 'userId and courseId required' }, { status: 400 });
        }

        const [course, user, enrollment] = await Promise.all([
            prisma.course.findFirst({
                where: { id: courseId, organization_id: organizationId },
                select: { id: true, title: true },
            }),
            prisma.user.findUnique({ where: { id: userId }, select: { username: true, email: true, profile: { select: { firstName: true, lastName: true } } } }),
            prisma.enrollment.findFirst({
                where: {
                    organization_id: organizationId,
                    userId,
                    courseId,
                },
                select: { id: true },
            }),
        ]);
        if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
        if (!enrollment) return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });

        const verifyCode = generateCertificateVerifyCode();
        const resolvedRecipientName = recipientName || getUserDisplayName(user) || user.username;

        const certificate = await prisma.certificate.upsert({
            where: { enrollmentId: enrollment.id },
            update: {
                userId,
                recipientName: resolvedRecipientName,
                status: 'issued',
            },
            create: {
                enrollmentId: enrollment.id,
                userId,
                verifyCode,
                recipientName: resolvedRecipientName,
                status: 'issued',
            },
            select: CERTIFICATE_SELECT,
        });

        await createNotification({
            organizationId,
            type: 'CERTIFICATE_ISSUED',
            title: 'Certificate Issued',
            message: `Your certificate for "${String(certificate?.enrollment?.courses?.title || 'Course').trim()}" is ready.`,
            payload: {
                kind: 'certificate_issued',
                enrollmentId: Number(certificate?.enrollmentId || enrollment.id || 0),
                courseId: Number(courseId || 0),
                actionUrl: '/training-results',
            },
            severity: 'info',
            category: 'COURSE',
            createdBy: Number(session?.uid || 0),
            recipientUserIds: [Number(userId || 0)],
        });

        return NextResponse.json({ success: true, certificate: mapCertificate(certificate) });
    } catch (err) {
        console.error('[certificates/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

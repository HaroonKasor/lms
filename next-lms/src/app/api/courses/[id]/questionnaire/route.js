import { NextResponse } from 'next/server';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { isPublicCourse, PUBLIC_VISIBILITY_SELECT } from '@/lib/server/public-catalogue';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { questionnaireError } from '@/lib/questionnaire/errors';
import {
    getQuestionnaire, mapQuestionnaire, parseId, submitQuestionnaire,
} from '@/lib/questionnaire/service';
import { releaseCertificateAfterQuestionnaire } from '@/lib/questionnaire/release';

const WRITE_LIMIT = { windowMs: 60 * 1000, maxAttempts: 20 };

function isAdmin(session) {
    return Boolean(session?.isAdmin || String(session?.role || '').toUpperCase() === 'ADMIN');
}

function isInstructor(session) {
    return String(session?.role || '').toUpperCase() === 'INSTRUCTOR';
}

async function auth(request) {
    const result = await requireSession(request);
    if (result.response) return { response: questionnaireError(401, 'UNAUTHORIZED') };
    return { session: result.session };
}

function errorResponse(error) {
    const status = {
        INVALID_ID: 400, INVALID_JSON: 400, INVALID_ANSWERS: 400, INVALID_QUESTION: 400,
        DUPLICATE_QUESTION: 400, INVALID_ANSWER_TYPE: 400, INVALID_SCALE_VALUE: 400,
        INVALID_OPTION: 400, INVALID_TEXT: 400, REQUIRED_UNANSWERED: 400,
        NOT_ELIGIBLE: 403, FORBIDDEN: 403, ALREADY_ANSWERED: 409, RATE_LIMITED: 429,
    }[error?.code] || 500;
    return questionnaireError(status, error?.code || 'INTERNAL_ERROR', error?.field, error?.missing ? { missing: error.missing } : {});
}

export async function GET(request, { params }) {
    const checked = await auth(request);
    if (checked.response) return checked.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    const { searchParams } = new URL(request.url);
    const preview = searchParams.get('preview') === '1';
    try {
        const organizationId = await ensureDefaultOrganization();
        const course = await prisma.course.findFirst({
            where: { id: BigInt(id), organization_id: BigInt(organizationId), deletedAt: null },
            select: { id: true, createdById: true, questionnaireId: true, ...PUBLIC_VISIBILITY_SELECT },
        });
        if (!course) return questionnaireError(404, 'COURSE_NOT_FOUND');
        if (preview && !isAdmin(checked.session) && (!isInstructor(checked.session) || Number(course.createdById) !== Number(checked.session.uid))) {
            return questionnaireError(isInstructor(checked.session) ? 404 : 403, isInstructor(checked.session) ? 'COURSE_NOT_FOUND' : 'FORBIDDEN');
        }
        const enrollment = await prisma.enrollment.findFirst({
            where: { courseId: course.id, userId: BigInt(checked.session.uid), status: { in: ['enrolled', 'in_progress', 'completed'] } },
            select: { id: true, status: true },
        });
        if (!preview && !isPublicCourse(course) && !enrollment) return questionnaireError(404, 'COURSE_NOT_FOUND');
        if (!course.questionnaireId) return NextResponse.json({ questionnaire: null, status: 'NOT_REQUIRED', requiredForCertificate: false });
        const questionnaire = await getQuestionnaire(Number(course.questionnaireId), organizationId);
        if (!questionnaire) return NextResponse.json({ questionnaire: null, status: 'NOT_REQUIRED', requiredForCertificate: false });
        if (preview) return NextResponse.json({ questionnaire: mapQuestionnaire(questionnaire), status: 'AVAILABLE', requiredForCertificate: questionnaire.requiredForCertificate });
        if (!enrollment || enrollment.status !== 'completed') {
            return NextResponse.json({ questionnaire: null, status: 'NOT_ELIGIBLE', requiredForCertificate: questionnaire.requiredForCertificate });
        }
        const existing = await prisma.questionnaireResponse.findFirst({
            where: { questionnaireId: questionnaire.id, courseId: course.id, userId: BigInt(checked.session.uid) },
            select: { id: true },
        });
        return NextResponse.json({
            questionnaire: mapQuestionnaire(questionnaire),
            status: existing ? 'ALREADY_ANSWERED' : 'AVAILABLE',
            requiredForCertificate: questionnaire.requiredForCertificate,
        });
    } catch (error) {
        console.error('[questionnaire/GET]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

export async function POST(request, { params }) {
    const checked = await auth(request);
    if (checked.response) return checked.response;
    if (String(checked.session?.role || '').toUpperCase() !== 'LEARNER') return questionnaireError(403, 'FORBIDDEN');
    const limited = takeRateLimitToken({ key: `questionnaire:${checked.session.uid}`, ...WRITE_LIMIT });
    if (!limited.allowed) return questionnaireError(429, 'RATE_LIMITED', null, { retryAfter: limited.retryAfterSeconds });
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    let body;
    try {
        body = await readJsonCapped(request);
    } catch (error) {
        if (isBodyTooLarge(error)) return payloadTooLargeResponse();
        return questionnaireError(400, 'INVALID_JSON');
    }
    try {
        const organizationId = await ensureDefaultOrganization();
        const course = await prisma.course.findFirst({
            where: { id: BigInt(id), organization_id: BigInt(organizationId), deletedAt: null },
            select: { id: true, questionnaireId: true },
        });
        if (!course) return questionnaireError(404, 'COURSE_NOT_FOUND');
        const questionnaire = course.questionnaireId ? await getQuestionnaire(Number(course.questionnaireId), organizationId) : null;
        if (!questionnaire) return questionnaireError(403, 'NOT_ELIGIBLE');
        const enrollment = await prisma.enrollment.findFirst({
            where: { courseId: course.id, userId: BigInt(checked.session.uid), status: 'completed' },
            select: { id: true },
        });
        if (!enrollment) return questionnaireError(403, 'NOT_ELIGIBLE');
        try {
            await submitQuestionnaire({
                questionnaire,
                courseId: course.id,
                userId: checked.session.uid,
                enrollmentId: enrollment.id,
                answers: body?.answers,
            });
        } catch (error) {
            // A retry after a failed release: the answers are stored, so make
            // sure the certificate is released (issue-once), then report as before.
            if (error?.code === 'ALREADY_ANSWERED' && questionnaire.requiredForCertificate) {
                await releaseCertificateAfterQuestionnaire({ enrollmentId: enrollment.id, courseId: course.id })
                    .catch(() => console.error('[questionnaire/POST] certificate release retry failed'));
            }
            throw error;
        }
        let certificateReady = false;
        if (questionnaire.requiredForCertificate) {
            try {
                certificateReady = await releaseCertificateAfterQuestionnaire({ enrollmentId: enrollment.id, courseId: course.id });
            } catch {
                // The answers are saved; a failed release must not turn into a
                // 500 the learner cannot recover from. Retrying the submit (or
                // the next completion event) releases it.
                console.error('[questionnaire/POST] certificate release failed');
            }
        }
        // This is deliberately about this submission's transition, not the
        // certificate's final state: a previous issue/revocation is not a new
        // release for the learner to toast or download.
        return NextResponse.json({ ok: true, certificateReady });
    } catch (error) {
        if (error?.code) return errorResponse(error);
        console.error('[questionnaire/POST]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

import { NextResponse } from 'next/server';
import { authoringError } from '@/lib/course-authoring/rules';
import { createRoundQrToken, roundQrTtlSeconds } from '@/lib/course-authoring/qr';
import { authoringRequest, managedCourse, respondAuthoringError } from '@/lib/course-authoring/route-utils';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { isBodyTooLarge, readBodyBytes } from '@/lib/server/request-validation';
import { configuredAppOrigin, qrConfirmPath } from '@/lib/server/qr-enroll';

const ID = /^\d{1,15}$/;

/**
 * POST /api/admin/courses/:id/rounds/:roundId/qr [{ regenerate?: true }]
 * Mints a signed enrolment QR/link for a round (only when asked: the admin UI
 * calls this from the "QR" action, not on page view). { regenerate: true }
 * ("สร้างใหม่") bumps the round's QR version first, so every older link stops
 * working (4c item 7). Every mint is audited.
 */
export async function POST(request, { params }) {
    try {
        const context = await authoringRequest(request);
        if (context.response) return context.response;
        const { id, roundId } = await params;
        if (!ID.test(String(id || ''))) throw authoringError('COURSE_NOT_FOUND', 'Course not found.');
        if (!ID.test(String(roundId || ''))) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        let regenerate = false;
        if (request.body) {
            // No body, or an empty one, means {} (QA round 3 N8); errors are coded.
            let body = {};
            try {
                const text = new TextDecoder('utf-8').decode(await readBodyBytes(request, 4 * 1024)).trim();
                body = text ? JSON.parse(text) : {};
            } catch (error) {
                if (isBodyTooLarge(error)) throw authoringError('PAYLOAD_TOO_LARGE', 'Body too large.');
                throw authoringError('INVALID_JSON', 'The request body must be a JSON object.');
            }
            if (!body || typeof body !== 'object' || Array.isArray(body)) throw authoringError('INVALID_JSON', 'The request body must be a JSON object.');
            for (const key of Object.keys(body)) {
                if (key !== 'regenerate') throw authoringError('UNKNOWN_FIELD', 'Unsupported field.', key);
            }
            if (body.regenerate !== undefined && typeof body.regenerate !== 'boolean') {
                throw authoringError('INVALID_REGENERATE', 'regenerate must be true or false.', 'regenerate');
            }
            regenerate = body.regenerate === true;
        }
        const course = await managedCourse(id, context.organizationId, context.session);
        const round = await prisma.cohorts.findFirst({ where: { id: Number(roundId), course_id: course.id }, select: { id: true } });
        if (!round) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        if (regenerate) await prisma.$executeRaw`UPDATE cohorts SET qr_token_version = qr_token_version + 1 WHERE id = ${round.id}`;
        const [versionRow] = await prisma.$queryRaw`SELECT qr_token_version AS version FROM cohorts WHERE id = ${round.id}`;
        const version = Number(versionRow?.version || 0);
        const token = await createRoundQrToken({
            kind: 'round-qr-enroll',
            courseId: Number(course.id),
            cohortId: Number(round.id),
            qv: version,
            nonce: crypto.randomUUID(),
        });
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: regenerate ? 'QR_REGENERATE' : 'QR_MINT',
            entity: 'ROUND',
            entityId: Number(round.id),
            message: regenerate ? 'Regenerated round QR (older links revoked)' : 'Minted round QR link',
            details: { courseId: Number(course.id), version },
        }).catch(() => console.error('[rounds/qr] audit write failed'));
        // The QR opens the read-only confirm page; enrolment is POST /api/enroll/qr.
        const path = qrConfirmPath(token);
        const origin = configuredAppOrigin();
        return NextResponse.json({ token, path, url: origin ? `${origin}${path}` : path, expiresInSeconds: roundQrTtlSeconds(), version });
    } catch (error) {
        return respondAuthoringError(error);
    }
}

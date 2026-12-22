// Server-only data for the QR enrolment confirm page (/enroll/qr/confirm?t=).
//
// The token is checked here exactly as GET /enroll/qr checks it (session
// secret, then the dedicated round-QR secret; kind must be qr-enroll or
// round-qr-enroll). Only a valid, unexpired token shows any course data;
// the course and round are read from the DB by the ids inside the signed
// token, never from the query string. Nothing is written: enrolment still
// happens in GET /enroll/qr when the learner confirms.
import prisma from '@/lib/prisma';
import { verifySessionToken } from '@/lib/session';
import { verifyRoundQrToken } from '@/lib/course-authoring/qr';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { loadCourse, readEnrolmentFacts } from '@/components/course-detail/data';
import { roundAvailability } from '@/components/course-detail/state';

export const TOKEN_MAX = 2048;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const KINDS = new Set(['qr-enroll', 'round-qr-enroll']);

/** Signature + expiry + kind. Returns the payload or null (expired and forged look the same). */
export async function verifyQrToken(token) {
    if (typeof token !== 'string' || token.length > TOKEN_MAX || !TOKEN_SHAPE.test(token)) return null;
    let payload = null;
    try {
        payload = (await verifySessionToken(token)) || (await verifyRoundQrToken(token));
    } catch {
        // ROUND_QR_SIGNING_SECRET missing: no round token can be valid.
        payload = payload || null;
    }
    if (!payload || !KINDS.has(payload.kind)) return null;
    const courseId = Number(payload.courseId);
    if (!Number.isInteger(courseId) || courseId <= 0) return null;
    const cohortId = Number(payload.cohortId);
    const sectionId = Number(payload.sectionId);
    return {
        kind: payload.kind,
        courseId,
        cohortId: Number.isInteger(cohortId) && cohortId > 0 ? cohortId : null,
        sectionId: Number.isInteger(sectionId) && sectionId > 0 ? sectionId : null,
    };
}

/**
 * A course-level token (no round, no legacy section) does not say which round
 * to join, so the learner chooses one (product flow, feature map #11). The
 * rounds are the ones the course page offers (GET /api/courses/:id), with the
 * same availability rule; the server re-checks everything on enrolment.
 */
async function roundsToChoose(courseId, now = Date.now()) {
    const [detail, facts] = await Promise.all([loadCourse(courseId), readEnrolmentFacts(courseId).catch(() => null)]);
    if (detail.status !== 'ok') return [];
    return (detail.course.rounds || []).map((round) => {
        const extra = facts?.rounds?.get(Number(round.id)) || {};
        const shaped = {
            id: Number(round.id),
            name: round.name || '',
            startAt: round.startAt || null,
            endAt: round.endAt || null,
            registrationStart: round.registrationStart || null,
            registrationEnd: round.registrationEnd || null,
            maxLearners: round.maxLearners ?? null,
            seatsTaken: extra.seatsTaken ?? 0,
            approval: Boolean(extra.approval),
        };
        return { ...shaped, availability: roundAvailability(shaped, now) };
    });
}

/**
 * { state: 'invalid' } or { state: 'ok', token, course, round }.
 * A deleted or unknown course is treated as invalid too.
 */
export async function loadQrEnrolment(token) {
    const payload = await verifyQrToken(token);
    if (!payload) return { state: 'invalid' };
    try {
        const organizationId = await ensureDefaultOrganization();
        const course = await prisma.course.findFirst({
            where: { id: payload.courseId, organization_id: organizationId, deletedAt: null },
            select: { id: true, title: true, estimatedMinutes: true, hasCertificate: true, coverImagePath: true, categories: { select: { name: true } } },
        });
        if (!course) return { state: 'invalid' };
        const round = payload.cohortId
            ? await prisma.cohorts.findFirst({ where: { id: payload.cohortId, course_id: course.id }, select: { id: true, name: true, start_at: true, end_at: true } })
            : null;
        if (payload.cohortId && !round) return { state: 'invalid' };
        const rounds = !payload.cohortId && !payload.sectionId ? await roundsToChoose(Number(course.id)) : [];
        return {
            state: 'ok',
            token,
            course: {
                id: Number(course.id),
                title: course.title,
                estimatedMinutes: course.estimatedMinutes || null,
                hasCertificate: Boolean(course.hasCertificate),
                coverUrl: course.coverImagePath || null,
                category: course.categories?.name || null,
            },
            round: round ? { name: round.name, startAt: round.start_at ? round.start_at.toISOString() : null, endAt: round.end_at ? round.end_at.toISOString() : null } : null,
            // Course-level token: the rounds to choose from (empty → the token enrols as before).
            rounds,
        };
    } catch (error) {
        console.error('[qr-enroll] load failed', { name: error?.name, code: error?.code });
        return { state: 'error' };
    }
}

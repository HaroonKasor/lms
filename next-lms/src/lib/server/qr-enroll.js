// QR enrolment (L6.x). The QR / link opens /enroll/qr/confirm?t=… (read-only);
// the learner confirms with POST /api/enroll/qr { token }. GET never enrols:
// a GET that wrote let any site enrol a signed-in learner (CSRF).
import prisma from '@/lib/prisma';
import { verifySessionToken } from '@/lib/session';
import { verifyRoundQrToken } from '@/lib/course-authoring/qr';
import {
    evaluateLearnWindow,
    evaluateRegisterWindow,
    getCourseCompatMaps,
    getSectionCompatMaps,
} from '@/lib/server/compat-db';
import { listUserRoleCodes } from '@/lib/server/enterprise-context';
import { createAdminNotification } from '@/lib/server/notifications';
import { findMissingPrerequisites, resolvePrerequisiteCourses } from '@/lib/server/enrollment-rules';

export const QR_TOKEN_MAX = 2048;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const KINDS = new Set(['qr-enroll', 'round-qr-enroll']);

/** The public base URL for links (APP_URL first), or '' when not configured. */
export function configuredAppOrigin() {
    for (const value of [process.env.APP_URL, process.env.NEXT_PUBLIC_APP_URL]) {
        const raw = String(value || '').trim();
        if (!raw) continue;
        try {
            return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
        } catch {
            // try the next one
        }
    }
    return '';
}

/** Path of the read-only confirm page for a QR token. */
export function qrConfirmPath(token) {
    return `/enroll/qr/confirm?${new URLSearchParams({ t: token })}`;
}

/**
 * Signature (session secret, then the round-QR secret) + expiry + kind.
 * Returns { kind, courseId, cohortId, sectionId } or null; an expired and a
 * forged token look the same.
 */
export async function verifyEnrolQrToken(token) {
    if (typeof token !== 'string' || token.length > QR_TOKEN_MAX || !TOKEN_SHAPE.test(token)) return null;
    let payload = null;
    try {
        payload = await verifySessionToken(token);
    } catch {
        payload = null;
    }
    if (!payload) {
        try {
            payload = await verifyRoundQrToken(token);
        } catch {
            // ROUND_QR_SIGNING_SECRET missing: no round token can be valid.
            payload = null;
        }
    }
    if (!payload || !KINDS.has(payload.kind)) return null;
    const courseId = Number(payload.courseId);
    if (!Number.isSafeInteger(courseId) || courseId <= 0) return null;
    const cohortId = Number(payload.cohortId);
    const sectionId = Number(payload.sectionId);
    if (payload.kind === 'round-qr-enroll' && !(Number.isSafeInteger(cohortId) && cohortId > 0)) return null;
    if (payload.kind === 'round-qr-enroll') {
        // "สร้างใหม่" bumps the round's version: older links are revoked (4c item 7).
        const [row] = await prisma.$queryRaw`SELECT qr_token_version AS version FROM cohorts WHERE id = ${cohortId}`;
        if (!row || Number(row.version || 0) !== Number(payload.qv || 0)) return null;
    }
    return {
        kind: payload.kind,
        courseId,
        cohortId: Number.isSafeInteger(cohortId) && cohortId > 0 ? cohortId : null,
        sectionId: Number.isSafeInteger(sectionId) && sectionId > 0 ? sectionId : null,
    };
}

/**
 * Same-origin check for state-changing requests. The Origin header must be
 * this app (APP_URL or the request's own origin); without Origin, the
 * browser's Sec-Fetch-Site must say same-origin. Non-browser clients that
 * send neither are refused.
 */
export function isSameOriginRequest(request) {
    const origin = String(request.headers.get('origin') || '').trim();
    const allowed = new Set([new URL(request.url).origin]);
    const configured = configuredAppOrigin();
    if (configured) allowed.add(configured);
    if (origin) return allowed.has(origin);
    const site = String(request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
    return site === 'same-origin';
}

function isTruthyFlag(value) {
    if (value === true) return true;
    if (value === false || value == null) return false;
    if (typeof value === 'number') return value > 0;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (!normalized) return false;
        if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
        if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
    }
    return Boolean(value);
}

function normalizeEnrollmentRoleCode(value) {
    const normalized = String(value || '').trim().toUpperCase();
    if (!normalized) return '';
    if (normalized === 'ADMIN' || normalized === 'ADMINISTRATOR') return 'ADMIN';
    if (normalized === 'INSTRUCTOR' || normalized === 'INSTRUCTURE' || normalized === 'TEACHER') return 'INSTRUCTOR';
    if (normalized === 'LEARNER' || normalized === 'USER' || normalized === 'STUDENT') return 'LEARNER';
    return '';
}

function normalizeEnrollmentRoleCodes(input) {
    const source = Array.isArray(input) ? input : [input];
    const normalized = Array.from(new Set(source.map(normalizeEnrollmentRoleCode).filter(Boolean)));
    return normalized.length > 0 ? normalized : ['LEARNER'];
}

function resolveDisplayName(user) {
    const first = String(user?.profile?.firstName || '').trim();
    const last = String(user?.profile?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || String(user?.username || '').trim() || 'Learner';
}

/**
 * Course-level ("qr-enroll") tokens from /api/enrollments/qr-token: the rules
 * the old GET /enroll/qr applied, unchanged. Returns
 * { status: 'enrolled'|'pending', alreadyEnrolled, enrollmentId, courseId, sectionId }
 * or { error: <lower-case reason> }.
 */
export async function enrollFromCourseQr({ session, organizationId, courseId, sectionId }) {
    const userId = Number(session.uid);
    const course = await prisma.course.findFirst({
        where: { id: courseId, organization_id: organizationId },
        select: { id: true, title: true, maxEnrollment: true },
    });
    if (!course) return { error: 'course_not_found' };

    const courseCompatMaps = await getCourseCompatMaps([course.id]);
    const courseAutoApprove = courseCompatMaps?.autoApproveByCourseId?.[String(course.id)] !== false;
    const courseSettings = courseCompatMaps?.courseSettingsByCourseId?.[String(course.id)] || {};
    const prerequisiteCourses = await resolvePrerequisiteCourses({
        organizationId,
        prerequisites: courseSettings?.prerequisites || [],
        excludeCourseId: course.id,
    });

    const existing = await prisma.enrollment.findUnique({
        where: { userId_courseId_organization_id: { userId, courseId: course.id, organization_id: organizationId } },
        select: { id: true, status: true },
    });
    const existingStatus = String(existing?.status || '').toLowerCase();
    if (['rejected', 'suspended'].includes(existingStatus)) return { error: 'enrollment_not_available' };
    const hasActiveExistingEnrollment = Boolean(existing && !['dropped', 'cancelled'].includes(existingStatus));
    const shouldReactivateEnrollment = Boolean(existing && ['dropped', 'cancelled'].includes(existingStatus));
    let effectiveAutoApprove = courseAutoApprove;

    if (prerequisiteCourses.length > 0 && !hasActiveExistingEnrollment) {
        const missingPrerequisites = await findMissingPrerequisites({ userId, organizationId, prerequisiteCourses });
        if (missingPrerequisites.length > 0) return { error: 'missing_prerequisites' };
    }

    if (!session.isAdmin) {
        const courseWindow = evaluateRegisterWindow(courseSettings);
        if (!courseWindow.allowed) {
            return { error: courseWindow.reason === 'not_open_yet' ? 'course_register_not_open' : 'course_register_closed' };
        }
    }

    let validSectionId = null;
    const selectedSection = sectionId
        ? await prisma.section.findFirst({ where: { id: sectionId, courseId: course.id }, select: { id: true, isActive: true, maxLearner: true } })
        : await prisma.section.findFirst({
            where: { courseId: course.id, isActive: true },
            select: { id: true, isActive: true, maxLearner: true },
            orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
        });
    if (sectionId && (!selectedSection?.id || selectedSection.isActive === false)) return { error: 'invalid_section' };

    if (selectedSection?.id) {
        const sectionCompatMaps = await getSectionCompatMaps([selectedSection.id]);
        const sectionSettings = sectionCompatMaps?.sectionSettingsBySectionId?.[String(selectedSection.id)] || {};
        const targetRoleCodes = normalizeEnrollmentRoleCodes(await listUserRoleCodes(userId, organizationId));
        const allowedRoleCodes = new Set(normalizeEnrollmentRoleCodes(sectionSettings?.groups || []));
        if (!targetRoleCodes.some((code) => allowedRoleCodes.has(code))) return { error: 'forbidden_by_role' };

        if (typeof sectionSettings?.autoApprove === 'boolean') effectiveAutoApprove = sectionSettings.autoApprove;

        if (!session.isAdmin) {
            const sectionRegisterWindow = evaluateRegisterWindow(sectionSettings);
            if (!sectionRegisterWindow.allowed) {
                return { error: sectionRegisterWindow.reason === 'not_open_yet' ? 'section_register_not_open' : 'section_register_closed' };
            }
            if (!evaluateLearnWindow(sectionSettings).allowed) return { error: 'section_expired' };
        }

        const sectionMaxLearner = Number(selectedSection.maxLearner || 0);
        const isSectionUnlimited = isTruthyFlag(sectionSettings?.registerUnlimit)
            || isTruthyFlag(sectionSettings?.maxLearnerUnlimit)
            || !(Number.isFinite(sectionMaxLearner) && sectionMaxLearner > 0);
        if (sectionMaxLearner > 0 && !isSectionUnlimited && !hasActiveExistingEnrollment) {
            const reservedSeats = await prisma.learningProgress.findMany({
                where: { sectionId: selectedSection.id, enrollments: { organization_id: organizationId, status: { notIn: ['dropped', 'cancelled'] } } },
                distinct: ['enrollmentId'],
                select: { enrollmentId: true },
            });
            if (reservedSeats.length >= sectionMaxLearner) return { error: 'section_full' };
        }
        validSectionId = selectedSection.id;
    }

    const shouldUpgradePendingEnrollment = Boolean(existing && existingStatus === 'enrolled' && effectiveAutoApprove);
    const courseMaxEnrollment = Number(course.maxEnrollment || 0);
    const isCourseUnlimited = isTruthyFlag(courseSettings?.registerUnlimit)
        || isTruthyFlag(courseSettings?.maxLearnerUnlimit)
        || !(Number.isFinite(courseMaxEnrollment) && courseMaxEnrollment > 0);
    if (!validSectionId && !hasActiveExistingEnrollment && !isCourseUnlimited) {
        const currentCount = await prisma.enrollment.count({
            where: { organization_id: organizationId, courseId: course.id, status: { notIn: ['dropped', 'cancelled'] } },
        });
        if (currentCount >= courseMaxEnrollment) return { error: 'course_full' };
    }

    const enrollment = await prisma.enrollment.upsert({
        where: { userId_courseId_organization_id: { userId, courseId: course.id, organization_id: organizationId } },
        update: (shouldReactivateEnrollment || shouldUpgradePendingEnrollment)
            ? { status: effectiveAutoApprove ? 'in_progress' : 'enrolled', progressPercent: 0, startedAt: null, completedAt: null, lastActivityAt: null }
            : {},
        create: { userId, courseId: course.id, organization_id: organizationId, status: effectiveAutoApprove ? 'in_progress' : 'enrolled', progressPercent: 0 },
        select: { id: true, status: true },
    });

    if (validSectionId) {
        await prisma.learningProgress.upsert({
            where: { enrollmentId_sectionId: { enrollmentId: enrollment.id, sectionId: validSectionId } },
            update: {},
            create: { enrollmentId: enrollment.id, courseId: course.id, sectionId: validSectionId, status: 'not_started', progressPercent: 0 },
        }).catch(() => console.error('[enroll/qr] reserve section seat failed'));
    }

    if (!effectiveAutoApprove && !session.isAdmin && !hasActiveExistingEnrollment) {
        try {
            const learner = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, profile: { select: { firstName: true, lastName: true } } } });
            await createAdminNotification({
                organizationId,
                type: 'ENROLLMENT_APPROVAL_REQUESTED',
                title: 'Enrollment Approval Requested',
                message: `${resolveDisplayName(learner)} requested enrollment for "${String(course.title || 'Course').trim()}".`,
                payload: { kind: 'enrollment_approval_requested', enrollmentId: Number(enrollment.id || 0), courseId: Number(course.id || 0), userId, actionUrl: '/admin-dashboard/learn/enrollment' },
                createdBy: userId,
            });
        } catch {
            console.error('[enroll/qr] admin notification failed');
        }
    }

    const pending = String(enrollment.status).toLowerCase() === 'enrolled' && !session.isAdmin;
    return {
        status: pending ? 'pending' : 'enrolled',
        alreadyEnrolled: hasActiveExistingEnrollment && !shouldUpgradePendingEnrollment,
        enrollmentId: Number(enrollment.id),
        courseId: Number(course.id),
        sectionId: validSectionId ? Number(validSectionId) : null,
    };
}

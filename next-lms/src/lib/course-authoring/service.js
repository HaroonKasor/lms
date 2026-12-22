import { checkAuthoringEnrollment } from './enrollment';
import { isRetryableTransactionError, withDeadlockRetry } from '@/lib/server/db-retry';
import {
    applyCourseType,
    authoringError,
    effectiveRoundValue,
    isCatalogueVisible,
    isExamSetLocked,
    sanitizeRichText,
    validateCoverImage,
    validateExamSettings,
    validateGradeBands,
    validatePublishing,
} from './rules';
import { findMissingPrerequisites } from '@/lib/server/enrollment-rules';
import { getUserGroupMapByUserIds } from '@/lib/server/user-group-membership-db';
import { getGroupCodesByIdsFromDb } from '@/lib/server/group-directory-db';

/** Converts a thrown authoring error to the API's stable error body. */
export function authoringErrorBody(error) {
    const isCodedError = Boolean(error?.code);
    return {
        error: {
            code: isCodedError ? error.code : 'INTERNAL_ERROR',
            message: isCodedError ? error.message : 'An unexpected error occurred.',
            ...(isCodedError && error?.field ? { field: error.field } : {}),
        },
    };
}

/** Checks whether a session can manage a course under the own-only rule. */
export function canManageCourse(session, course) {
    if (session?.isAdmin) return true;
    return String(session?.role || '').toLowerCase() === 'instructor'
        && Number(course?.createdById) === Number(session?.uid);
}

/** Refuses deletion when any enrolment still belongs to a course or round. */
export function assertNoEnrollments(count, entity) {
    if (Number(count) > 0) {
        const isCourse = entity === 'course';
        throw authoringError(
            isCourse ? 'COURSE_HAS_ENROLMENTS' : 'ROUND_HAS_ENROLMENTS',
            `${isCourse ? 'Courses' : 'Rounds'} with enrolments cannot be deleted.`
        );
    }
}

/** Converts one incoming course payload into persistence data without changing omitted PATCH fields. */
export function prepareCourseData(payload, existing = null, { draft = false } = {}) {
    // "Save draft" would turn a live course inactive and hidden (4b item 8).
    if (draft && existing && existing.authoringStatus === 'active') {
        throw authoringError('COURSE_NOT_DRAFT', 'This course is live; save it as a normal update instead of a draft.', 'saveDraft');
    }
    const type = applyCourseType(payload, existing);
    const data = {
        authoringType: type.authoringType,
        mediaCourseId: type.mediaCourseId,
        examCategoryKey: type.examCategoryKey,
    };
    if (payload.description !== undefined) {
        const description = sanitizeRichText(payload.description, 'description');
        if (!description && !draft) throw authoringError('DESCRIPTION_REQUIRED', 'Description is required.', 'description');
        data.description = description || null;
    } else if (!draft && !existing?.description) {
        throw authoringError('DESCRIPTION_REQUIRED', 'Description is required.', 'description');
    }
    if (payload.preTest !== undefined) data.preTestConfig = validateExamSettings(payload.preTest, { fieldPrefix: 'preTest.' });
    if (payload.postTest !== undefined) {
        const postTest = validateExamSettings(payload.postTest, { postTest: true, fieldPrefix: 'postTest.' });
        if (postTest && payload.postTest.gradeBands !== undefined) {
            let gradeBands;
            try {
                gradeBands = validateGradeBands(payload.postTest.gradeBands);
            } catch (error) {
                if (error?.field) error.field = `postTest.${error.field}`;
                throw error;
            }
            postTest.gradeBands = gradeBands.bands;
            postTest.uncovered = gradeBands.uncovered;
        }
        data.postTestConfig = postTest;
    }
    // Canonical bindings (4b item 10 / 4c item 9): the questionnaire is bound by
    // questionnaireId through PUT /api/admin/courses/:id/questionnaire, the
    // certificate template by certificateTemplateId through
    // PUT /api/admin/courses/:id/certificate-template. The legacy
    // questionnaire.surveyId / certificateTemplateKey body fields are ignored on
    // write; stored values are still returned for older readers.
    const hasPublishingFields = ['status', 'visibility', 'approval', 'certificate', 'autoApproveCertificate', 'allowPrint']
        .some((key) => payload[key] !== undefined);
    if (draft || hasPublishingFields || !existing) {
        Object.assign(data, validatePublishing(payload, { draft, type: type.authoringType }));
    }
    if (payload.coverImagePath !== undefined || payload.coverImage !== undefined) {
        data.coverImagePath = validateCoverImage(payload.coverImage ?? payload.coverImagePath);
    }
    if (payload.registration !== undefined) data.registrationConfig = validateRegistrationConfig(payload.registration);
    return data;
}

/** Validates and creates persistence data for a round. */
export function prepareRoundData(payload, course, existing = null, attempts = []) {
    const name = payload.name === undefined ? existing?.name : String(payload.name || '').trim();
    const code = payload.code === undefined ? existing?.code : String(payload.code || '').trim();
    const detailInput = payload.detail === undefined ? existing?.detail : payload.detail;
    const detail = detailInput === undefined ? undefined : sanitizeRichText(detailInput, 'detail');
    if (!name || name.length > 255) {
        throw authoringError('INVALID_ROUND_NAME', 'Round name is required and must be at most 255 characters.', 'name');
    }
    if (!code || code.length > 100) {
        throw authoringError('INVALID_ROUND_CODE', 'Round code is required and must be at most 100 characters.', 'code');
    }
    if (!detail) throw authoringError('DETAIL_REQUIRED', 'Round detail is required.', 'detail');

    const registrationStart = payload.registrationStart === undefined
        ? existing?.registration_start
        : toDate(payload.registrationStart, 'registrationStart');
    const registrationEnd = payload.registrationEnd === undefined
        ? existing?.registration_end
        : toDate(payload.registrationEnd, 'registrationEnd');
    const learningStart = payload.learningStart === undefined ? existing?.start_at : toDate(payload.learningStart, 'learningStart');
    const learningEnd = payload.learningEnd === undefined ? existing?.end_at : toDate(payload.learningEnd, 'learningEnd');
    assertDateOrder(registrationStart, registrationEnd, 'registrationEnd');
    assertDateOrder(learningStart, learningEnd, 'learningEnd');
    const maxLearners = payload.maxLearners === undefined ? existing?.max_learners : normalizeMaxLearners(payload.maxLearners);
    const publishingSource = {
        status: payload.status ?? existing?.authoringStatus ?? course?.authoringStatus,
        visibility: payload.visibility ?? existing?.authoringVisibility ?? course?.authoringVisibility,
        approval: payload.approval ?? existing?.authoringApproval ?? course?.authoringApproval,
        certificate: payload.certificate ?? existing?.authoringCertificate ?? course?.authoringCertificate,
        autoApproveCertificate: payload.autoApproveCertificate ?? existing?.autoApproveCertificate ?? course?.autoApproveCertificate,
        allowPrint: payload.allowPrint ?? existing?.allowCertificatePrint ?? course?.allowCertificatePrint,
    };
    const publishing = validatePublishing(publishingSource, { type: course?.authoringType });
    const examConfig = payload.exam === undefined ? existing?.examConfig : validateExamSettings(payload.exam, {
        required: course?.authoringType === 'EXAM',
        roundAttempts: true,
    });
    if (payload.exam !== undefined && existing?.examConfig?.examSetId !== undefined
        && Number(payload.exam?.examSetId) !== Number(existing.examConfig.examSetId) && isExamSetLocked(attempts)) {
        throw authoringError('EXAM_SET_LOCKED', 'The exam set is locked after the first learner attempt.', 'exam.examSetId');
    }
    return {
        code,
        name,
        detail,
        registration_start: registrationStart,
        registration_end: registrationEnd,
        start_at: learningStart,
        end_at: learningEnd,
        max_learners: maxLearners,
        ...publishing,
        groupIds: normalizeIds(payload.groupIds === undefined ? existing?.groupIds ?? [] : payload.groupIds),
        examConfig,
    };
}

/**
 * Completes all ordered DB-backed checks and reserves a round seat
 * serializably. Serialization conflicts (parallel confirms, the last-seat
 * race) are retried a bounded number of times so losers see the committed
 * state (ROUND_FULL / ALREADY_ENROLLED); exhausted retries throw
 * ENROLLMENT_BUSY instead of a raw P2034 (QA round 2 F8).
 */
export async function enrollInAuthoringRound(args) {
    try {
        return await withDeadlockRetry(() => enrollInAuthoringRoundOnce(args), { attempts: 4 });
    } catch (error) {
        if (isRetryableTransactionError(error)) throw authoringError('ENROLLMENT_BUSY', 'Enrollment is busy, please retry.');
        throw error;
    }
}

/**
 * Lists the safe round-choice payload for a learner and evaluates each choice
 * with the same ordered predicate as the enrolment mutation.  This is only a
 * hint for the QR picker: enrollInAuthoringRound repeats the checks inside its
 * transaction before reserving a seat.
 */
export async function listAuthoringRoundChoices({ prisma, organizationId, userId, courseId, now = new Date() }) {
    const [rounds, user, existingEnrollment] = await Promise.all([
        prisma.cohorts.findMany({
            where: { course_id: courseId, organization_id: organizationId },
            include: {
                courses: {
                    include: {
                        course_prerequisites_course_prerequisites_course_id_organization_idTocourses: {
                            include: { courses_course_prerequisites_prerequisite_course_id_organization_idTocourses: true },
                        },
                    },
                },
            },
            orderBy: [{ start_at: 'asc' }, { id: 'asc' }],
        }),
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true } }),
        prisma.enrollment.findUnique({ where: { userId_courseId_organization_id: { userId, courseId, organization_id: organizationId } } }),
    ]);

    const groupIds = Array.from(new Set(rounds.flatMap((round) => Array.isArray(round.groupIds) ? round.groupIds : [])));
    const [membershipMap, restrictedGroupMap] = await Promise.all([
        getUserGroupMapByUserIds([userId], organizationId),
        getGroupCodesByIdsFromDb(groupIds),
    ]);
    const prerequisiteCourses = rounds[0]?.courses
        ?.course_prerequisites_course_prerequisites_course_id_organization_idTocourses
        ?.map((item) => item.courses_course_prerequisites_prerequisite_course_id_organization_idTocourses)
        .filter(Boolean) || [];
    const missingPrerequisites = await findMissingPrerequisites({ userId, organizationId, prerequisiteCourses });
    const seatCounts = await Promise.all(rounds.map((round) => prisma.enrollment.count({
        where: { cohort_id: round.id, status: { in: ['enrolled', 'in_progress', 'pending'] } },
    })));

    return rounds.map((round, index) => {
        const course = round.courses;
        const decision = checkAuthoringEnrollment({
            course,
            round: {
                ...round,
                groupIds: (Array.isArray(round.groupIds) ? round.groupIds : [])
                    .map((id) => restrictedGroupMap.get(Number(id)) || String(id)),
            },
            user,
            userGroups: membershipMap.get(Number(userId)) || [],
            missingPrerequisites,
            existingEnrollment,
            enrolledCount: existingEnrollment && ['enrolled', 'in_progress', 'pending'].includes(existingEnrollment.status)
                ? seatCounts[index] - 1
                : seatCounts[index],
            now,
        });
        return {
            id: Number(round.id),
            name: String(round.name || ''),
            startAt: round.start_at || null,
            endAt: round.end_at || null,
            available: !decision.code,
        };
    });
}

async function enrollInAuthoringRoundOnce({ prisma, organizationId, userId, courseId, cohortId, now = new Date() }) {
    return prisma.$transaction(async (tx) => {
        const [round, user, existingEnrollment] = await Promise.all([
            tx.cohorts.findFirst({
                where: { id: cohortId, course_id: courseId, organization_id: organizationId },
                include: {
                    courses: {
                        include: {
                            course_prerequisites_course_prerequisites_course_id_organization_idTocourses: {
                                include: { courses_course_prerequisites_prerequisite_course_id_organization_idTocourses: true },
                            },
                        },
                    },
                },
            }),
            tx.user.findUnique({ where: { id: userId }, select: { id: true, status: true } }),
            tx.enrollment.findUnique({ where: { userId_courseId_organization_id: { userId, courseId, organization_id: organizationId } } }),
        ]);
        if (!round?.courses) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        const count = await tx.enrollment.count({
            where: { cohort_id: cohortId, status: { in: ['enrolled', 'in_progress', 'pending'] } },
        });
        const [membershipMap, restrictedGroupMap] = await Promise.all([
            getUserGroupMapByUserIds([userId], organizationId),
            getGroupCodesByIdsFromDb(Array.isArray(round.groupIds) ? round.groupIds : []),
        ]);
        const prerequisites = round.courses.course_prerequisites_course_prerequisites_course_id_organization_idTocourses
            .map((item) => item.courses_course_prerequisites_prerequisite_course_id_organization_idTocourses)
            .filter(Boolean);
        const missingPrerequisites = await findMissingPrerequisites({ userId, organizationId, prerequisiteCourses: prerequisites });
        const decision = checkAuthoringEnrollment({
            course: round.courses,
            round: {
                ...round,
                // Membership storage and user APIs expose stable group codes;
                // rounds persist legacy numeric group ids. Resolve them at the
                // boundary so both GROUPS_SOURCE modes enforce the same rule.
                groupIds: (Array.isArray(round.groupIds) ? round.groupIds : [])
                    .map((id) => restrictedGroupMap.get(Number(id)) || String(id)),
            },
            user,
            userGroups: membershipMap.get(Number(userId)) || [],
            missingPrerequisites,
            existingEnrollment,
            enrolledCount: existingEnrollment && ['enrolled', 'in_progress', 'pending'].includes(existingEnrollment.status)
                ? count - 1
                : count,
            now,
        });
        if (decision.code) {
            const error = authoringError(decision.code, 'Enrollment is not available.');
            error.missingCourses = decision.missingCourses;
            throw error;
        }
        const approval = effectiveRoundValue(round, round.courses, 'authoringApproval');
        const enrollment = await tx.enrollment.upsert({
            where: { userId_courseId_organization_id: { userId, courseId, organization_id: organizationId } },
            update: {
                cohort_id: cohortId,
                status: approval === 'admin' ? 'pending' : 'enrolled',
                progressPercent: 0,
                startedAt: null,
                completedAt: null,
                lastActivityAt: null,
                learningStartAt: approval === 'admin' ? null : round.start_at,
                learningEndAt: approval === 'admin' ? null : round.end_at,
            },
            create: {
                userId,
                courseId,
                cohort_id: cohortId,
                organization_id: organizationId,
                status: approval === 'admin' ? 'pending' : 'enrolled',
                learningStartAt: approval === 'admin' ? null : round.start_at,
                learningEndAt: approval === 'admin' ? null : round.end_at,
            },
        });
        return { enrollment, pending: approval === 'admin' };
    }, { isolationLevel: 'Serializable' });
}

/** Approves a pending enrolment while copying the current round learning dates. */
export async function approveRoundEnrollment(tx, enrollment) {
    if (enrollment?.status !== 'pending') {
        throw authoringError('INVALID_ENROLLMENT_STATUS', 'Only pending enrolments can be approved.', 'status');
    }
    return tx.enrollment.update({
        where: { id: enrollment.id },
        data: {
            status: 'enrolled',
            learningStartAt: enrollment.cohorts?.start_at ?? null,
            learningEndAt: enrollment.cohorts?.end_at ?? null,
        },
    });
}

/** Deletes exactly one learner's selected exam result before the route audits it. */
export async function resetRoundExamResult(tx, enrollmentId, examSetId) {
    return tx.quizAttempt.deleteMany({ where: { enrollmentId, quizId: examSetId } });
}

/** Filters persisted course rows with the catalogue policy. */
export function filterCatalogueCourses(courses) {
    return (courses || []).filter(isCatalogueVisible);
}

function toDate(value, field) {
    if (value == null || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw authoringError('INVALID_DATE', 'Date is invalid.', field);
    return date;
}

function assertDateOrder(start, end, field) {
    if (start && end && end < start) {
        throw authoringError('INVALID_DATE_RANGE', 'End date must be on or after the start date.', field);
    }
}

function normalizeMaxLearners(value) {
    if (value == null || value === '' || value === 'unlimited') return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw authoringError('INVALID_MAX_LEARNERS', 'Max learners must be greater than zero.', 'maxLearners');
    }
    return parsed;
}

function normalizeIds(values) {
    if (!Array.isArray(values)) {
        throw authoringError('INVALID_GROUP_IDS', 'Group IDs must be a list.', 'groupIds');
    }
    if (values.length > 200) {
        throw authoringError('TOO_MANY_GROUP_IDS', 'A round may have at most 200 group restrictions.', 'groupIds');
    }
    const ids = values.map((value) => Number(value));
    if (ids.some((value) => !Number.isInteger(value) || value <= 0)) {
        throw authoringError('INVALID_GROUP_IDS', 'Group IDs must be positive integers.', 'groupIds');
    }
    return Array.from(new Set(ids));
}

function validateRegistrationConfig(value) {
    if (value == null) return null;
    if (typeof value !== 'object' || Array.isArray(value)) {
        throw authoringError('INVALID_REGISTRATION', 'Registration settings must be an object.', 'registration');
    }
    const config = { ...value };
    for (const key of ['durationMinutes', 'maxLearners', 'lessonCount']) {
        if (config[key] === undefined || config[key] === null || config[key] === '') continue;
        const number = Number(config[key]);
        if (!Number.isInteger(number) || number < 0) {
            throw authoringError('INVALID_REGISTRATION', `${key} must be a non-negative integer.`, `registration.${key}`);
        }
        config[key] = number;
    }
    for (const key of ['registrationStart', 'registrationEnd']) {
        if (config[key] === undefined || config[key] === null || config[key] === '') continue;
        const parsed = new Date(config[key]);
        if (Number.isNaN(parsed.getTime())) {
            throw authoringError('INVALID_DATE', 'Registration date is invalid.', `registration.${key}`);
        }
        config[key] = parsed.toISOString();
    }
    if (config.registrationStart && config.registrationEnd
        && new Date(config.registrationEnd) < new Date(config.registrationStart)) {
        throw authoringError('INVALID_DATE_RANGE', 'End date must be on or after the start date.', 'registration.registrationEnd');
    }
    return config;
}

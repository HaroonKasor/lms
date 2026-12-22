import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization, resolveUserId } from '@/lib/server/enterprise-context';
import { getCourseCompatMaps, getSectionCompatMaps } from '@/lib/server/compat-db';
import { batchEnrollRound } from '@/lib/server/batch-enroll';
import { codedError } from '@/lib/server/api-errors';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import {
    buildPrerequisiteBlockedMessage,
    resolvePrerequisiteCourses,
    toDisplayCourseName,
} from '@/lib/server/enrollment-rules';

const DB_ACTIVE_STATUSES = new Set(['enrolled', 'in_progress', 'completed']);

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

function normalizeBatchStatus(value) {
    const key = String(value || 'APPROVED').trim().toUpperCase();
    if (key === 'LEARNING') return 'LEARNING';
    if (key === 'COMPLETED') return 'COMPLETED';
    if (key === 'FAILED') return 'FAILED';
    if (key === 'CANCELLED') return 'CANCELLED';
    return 'APPROVED';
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
    if (normalized.length > 0) return normalized;
    return ['LEARNER'];
}

function getAllowedRoleCodesForSection(sectionId, sectionSettingsBySectionId = {}) {
    const key = String(sectionId || '').trim();
    const sectionSettings = key ? (sectionSettingsBySectionId?.[key] || {}) : {};
    return normalizeEnrollmentRoleCodes(sectionSettings?.groups || []);
}

function canRoleEnroll(roleCodes = [], allowedRoleCodes = []) {
    const allowed = new Set(normalizeEnrollmentRoleCodes(allowedRoleCodes));
    return normalizeEnrollmentRoleCodes(roleCodes).some((code) => allowed.has(code));
}

function getPrimaryRoleCode(roleCodes = []) {
    const normalized = normalizeEnrollmentRoleCodes(roleCodes);
    if (normalized.includes('LEARNER')) return 'LEARNER';
    if (normalized.includes('INSTRUCTOR')) return 'INSTRUCTOR';
    if (normalized.includes('ADMIN')) return 'ADMIN';
    return normalized[0] || 'LEARNER';
}

function toEnrollmentUpdatePayload(targetStatus) {
    const now = new Date();

    if (targetStatus === 'LEARNING') {
        return {
            status: 'in_progress',
            startedAt: now,
            lastActivityAt: now,
            progressPercent: 1,
            completedAt: null,
        };
    }

    if (targetStatus === 'COMPLETED') {
        return {
            status: 'completed',
            startedAt: now,
            completedAt: now,
            lastActivityAt: now,
            progressPercent: 100,
        };
    }

    if (targetStatus === 'FAILED') {
        return {
            status: 'dropped',
            lastActivityAt: now,
        };
    }

    if (targetStatus === 'CANCELLED') {
        return {
            status: 'cancelled',
            lastActivityAt: now,
        };
    }

    return {
        status: 'enrolled',
        progressPercent: 0,
    };
}

function getDisplayName(user) {
    const first = String(user?.profile?.firstName || '').trim();
    const last = String(user?.profile?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || String(user?.username || user?.email || '').trim() || `User ${user?.id || ''}`;
}

export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;

        const organizationId = await ensureDefaultOrganization();
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        // Round batch (4c item 5): { courseId, cohortId, userKeys, dryRun } through the round rules.
        if (body.cohortId !== undefined) {
            try {
                const result = await batchEnrollRound({
                    session,
                    organizationId,
                    courseId: body.courseId,
                    cohortId: body.cohortId,
                    userKeys: body.userKeys,
                    dryRun: body.dryRun ?? false,
                });
                if (!result.dryRun) {
                    await writeAdminAudit({
                        organizationId,
                        actorUserId: session.uid,
                        action: 'BATCH_ENROLL',
                        entity: 'ENROLLMENT',
                        entityId: result.cohortId,
                        message: 'Batch enrolment into a round',
                        details: { courseId: result.courseId, cohortId: result.cohortId, total: result.total, summary: result.summary },
                    }).catch(() => console.error('[enrollments/batch] audit write failed'));
                }
                return NextResponse.json(result);
            } catch (error) {
                if (error?.status && error?.code) return codedError(error.status, error.code, error.message, error.field);
                throw error;
            }
        }
        // The legacy status batch below stays admin-only.
        if (!session.isAdmin) return codedError(403, 'FORBIDDEN', 'เฉพาะผู้ดูแลระบบ');

        const courseId = Number(body?.courseId || 0);
        const rawKeys = Array.isArray(body?.userKeys) ? body.userKeys : [];
        const targetStatus = normalizeBatchStatus(body?.status);

        if (!Number.isInteger(courseId) || courseId <= 0) {
            return NextResponse.json({ error: 'courseId is required' }, { status: 400 });
        }
        if (rawKeys.length === 0) {
            return NextResponse.json({ error: 'userKeys is required' }, { status: 400 });
        }
        if (rawKeys.length > 5000) {
            return NextResponse.json({ error: 'Maximum 5000 rows per batch' }, { status: 400 });
        }

        const course = await prisma.course.findFirst({
            where: {
                id: courseId,
                organization_id: organizationId,
            },
            select: {
                id: true,
                title: true,
                maxEnrollment: true,
            },
        });
        if (!course) {
            return NextResponse.json({ error: 'Course not found' }, { status: 404 });
        }

        const fallbackSection = await prisma.section.findFirst({
            where: {
                courseId: course.id,
                isActive: true,
            },
            select: { id: true, maxLearner: true },
            orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
        });
        const sectionCompatMaps = fallbackSection?.id
            ? await getSectionCompatMaps([Number(fallbackSection.id)])
            : null;
        const sectionSettingsBySectionId = sectionCompatMaps?.sectionSettingsBySectionId || {};
        const allowedRoleCodes = getAllowedRoleCodesForSection(
            fallbackSection?.id,
            sectionSettingsBySectionId
        );
        const fallbackSectionSettings = fallbackSection?.id
            ? (sectionSettingsBySectionId?.[String(fallbackSection.id)] || {})
            : {};

        const rows = rawKeys.map((raw, index) => ({
            rowNo: index + 1,
            input: String(raw || '').trim(),
        }));

        const uniqueKeyMap = new Map();
        for (const row of rows) {
            if (!row.input || uniqueKeyMap.has(row.input)) continue;
            uniqueKeyMap.set(row.input, null);
        }

        for (const userKey of uniqueKeyMap.keys()) {
            const userId = await resolveUserId(userKey);
            uniqueKeyMap.set(userKey, userId || null);
        }

        const resolvedUserIds = Array.from(
            new Set(Array.from(uniqueKeyMap.values()).filter((id) => Number.isInteger(id) && id > 0))
        );

        const orgUsers = resolvedUserIds.length > 0
            ? await prisma.organization_users.findMany({
                where: {
                    organization_id: organizationId,
                    user_id: { in: resolvedUserIds },
                },
                select: { user_id: true },
            })
            : [];
        const orgUserIdSet = new Set(orgUsers.map((row) => Number(row.user_id)));

        const users = resolvedUserIds.length > 0
            ? await prisma.user.findMany({
                where: { id: { in: resolvedUserIds } },
                include: {
                    profile: {
                        select: {
                            firstName: true,
                            lastName: true,
                        },
                    },
                },
            })
            : [];
        const userMap = new Map(users.map((user) => [Number(user.id), user]));

        const userRoleRows = resolvedUserIds.length > 0
            ? await prisma.userRole.findMany({
                where: {
                    organization_id: organizationId,
                    userId: { in: resolvedUserIds },
                },
                include: {
                    roles: {
                        select: { code: true },
                    },
                },
            })
            : [];
        const userRoleCodeMap = new Map();
        for (const row of userRoleRows) {
            const key = Number(row.userId);
            const existing = userRoleCodeMap.get(key) || [];
            const normalizedCode = normalizeEnrollmentRoleCode(row?.roles?.code);
            if (normalizedCode) existing.push(normalizedCode);
            userRoleCodeMap.set(key, existing);
        }

        const existingEnrollments = resolvedUserIds.length > 0
            ? await prisma.enrollment.findMany({
                where: {
                    organization_id: organizationId,
                    courseId: course.id,
                    userId: { in: resolvedUserIds },
                },
                select: {
                    id: true,
                    userId: true,
                    status: true,
                },
            })
            : [];
        const existingMap = new Map(existingEnrollments.map((enrollment) => [Number(enrollment.userId), enrollment]));

        let activeCount = await prisma.enrollment.count({
            where: {
                organization_id: organizationId,
                courseId: course.id,
                status: { in: Array.from(DB_ACTIVE_STATUSES) },
            },
        });

        const courseCompatMaps = await getCourseCompatMaps([course.id]);
        const courseSettings = courseCompatMaps?.courseSettingsByCourseId?.[String(course.id)] || {};
        const maxEnrollment = Number(course.maxEnrollment || 0);
        const hasCourseCapacity = Number.isInteger(maxEnrollment) && maxEnrollment > 0;
        const limitEnabled = hasCourseCapacity
            && !isTruthyFlag(courseSettings?.registerUnlimit)
            && !isTruthyFlag(courseSettings?.maxLearnerUnlimit);
        const maxSectionEnrollment = Number(fallbackSection?.maxLearner || 0);
        const hasSectionCapacity = Number.isInteger(maxSectionEnrollment) && maxSectionEnrollment > 0;
        const sectionLimitEnabled = hasSectionCapacity
            && !isTruthyFlag(fallbackSectionSettings?.registerUnlimit)
            && !isTruthyFlag(fallbackSectionSettings?.maxLearnerUnlimit);
        const prerequisiteCourses = await resolvePrerequisiteCourses({
            organizationId,
            prerequisites: courseSettings?.prerequisites || [],
            excludeCourseId: course.id,
        });
        const prerequisiteCourseIds = Array.from(
            new Set(
                prerequisiteCourses
                    .map((item) => Number(item?.id || 0))
                    .filter((id) => Number.isInteger(id) && id > 0)
            )
        );
        const completedPrerequisiteRows = (resolvedUserIds.length > 0 && prerequisiteCourseIds.length > 0)
            ? await prisma.enrollment.findMany({
                where: {
                    organization_id: organizationId,
                    userId: { in: resolvedUserIds },
                    courseId: { in: prerequisiteCourseIds },
                    status: 'completed',
                },
                select: {
                    userId: true,
                    courseId: true,
                },
            })
            : [];
        const completedPrerequisiteMap = new Map();
        for (const row of completedPrerequisiteRows) {
            const userId = Number(row?.userId || 0);
            const courseId = Number(row?.courseId || 0);
            if (!Number.isInteger(userId) || userId <= 0) continue;
            if (!Number.isInteger(courseId) || courseId <= 0) continue;
            const current = completedPrerequisiteMap.get(userId) || new Set();
            current.add(courseId);
            completedPrerequisiteMap.set(userId, current);
        }
        let sectionActiveCount = 0;
        if (sectionLimitEnabled && fallbackSection?.id) {
            const activeSectionReservations = await prisma.learningProgress.findMany({
                where: {
                    sectionId: Number(fallbackSection.id),
                    enrollments: {
                        organization_id: organizationId,
                        status: { in: Array.from(DB_ACTIVE_STATUSES) },
                    },
                },
                distinct: ['enrollmentId'],
                select: { enrollmentId: true },
            });
            sectionActiveCount = activeSectionReservations.length;
        }

        const processedUserIds = new Set();
        const updatePayload = toEnrollmentUpdatePayload(targetStatus);
        const results = [];

        let successCount = 0;
        let failedCount = 0;
        let skippedCount = 0;

        for (const row of rows) {
            if (!row.input) {
                failedCount += 1;
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    success: false,
                    message: 'Empty value',
                });
                continue;
            }

            const userId = uniqueKeyMap.get(row.input);
            if (!userId) {
                failedCount += 1;
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    success: false,
                    message: 'User not found',
                });
                continue;
            }

            if (!orgUserIdSet.has(Number(userId))) {
                failedCount += 1;
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    success: false,
                    message: 'User is not in this organization',
                });
                continue;
            }

            const userRoleCodes = userRoleCodeMap.get(Number(userId)) || [];
            if (!canRoleEnroll(userRoleCodes, allowedRoleCodes)) {
                failedCount += 1;
                const user = userMap.get(Number(userId));
                const role = getPrimaryRoleCode(userRoleCodes);
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: false,
                    message: `Role ${role} is not allowed for this section (allowed: ${allowedRoleCodes.join(', ')})`,
                });
                continue;
            }

            const existing = existingMap.get(Number(userId)) || null;
            const existingStatus = String(existing?.status || '').toLowerCase();
            const hasActiveExistingEnrollment = Boolean(existing && DB_ACTIVE_STATUSES.has(existingStatus));
            if (prerequisiteCourses.length > 0 && !hasActiveExistingEnrollment) {
                const completedCourseIdSet = completedPrerequisiteMap.get(Number(userId)) || new Set();
                const missingPrerequisites = prerequisiteCourses.filter((item) => !completedCourseIdSet.has(Number(item?.id || 0)));
                if (missingPrerequisites.length > 0) {
                    failedCount += 1;
                    const user = userMap.get(Number(userId));
                    results.push({
                        rowNo: row.rowNo,
                        input: row.input,
                        userId: Number(userId),
                        username: user?.username || '',
                        fullName: getDisplayName(user),
                        success: false,
                        message: buildPrerequisiteBlockedMessage(missingPrerequisites),
                        missingPrerequisites: missingPrerequisites.map((courseItem) => ({
                            id: Number(courseItem?.id || 0),
                            name: toDisplayCourseName(courseItem),
                        })),
                    });
                    continue;
                }
            }

            if (processedUserIds.has(Number(userId))) {
                skippedCount += 1;
                const user = userMap.get(Number(userId));
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: true,
                    skipped: true,
                    message: 'Duplicate row in file (already processed)',
                });
                continue;
            }

            const consumesSeat = limitEnabled && (!existing || !DB_ACTIVE_STATUSES.has(String(existing.status || '').toLowerCase()));
            const consumesSectionSeat = sectionLimitEnabled && (!existing || !DB_ACTIVE_STATUSES.has(String(existing.status || '').toLowerCase()));
            if (consumesSeat && activeCount >= maxEnrollment) {
                failedCount += 1;
                const user = userMap.get(Number(userId));
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: false,
                    message: `Course is full (${maxEnrollment} seats)`,
                });
                continue;
            }
            if (consumesSectionSeat && sectionActiveCount >= maxSectionEnrollment) {
                failedCount += 1;
                const user = userMap.get(Number(userId));
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: false,
                    message: `Section is full (${maxSectionEnrollment} seats)`,
                });
                continue;
            }

            try {
                let enrollment;
                if (existing) {
                    enrollment = await prisma.enrollment.update({
                        where: { id: Number(existing.id) },
                        data: updatePayload,
                        select: { id: true, status: true },
                    });
                } else {
                    enrollment = await prisma.enrollment.create({
                        data: {
                            userId: Number(userId),
                            courseId: Number(course.id),
                            organization_id: Number(organizationId),
                            ...updatePayload,
                        },
                        select: { id: true, status: true },
                    });
                    existingMap.set(Number(userId), {
                        id: enrollment.id,
                        userId: Number(userId),
                        status: enrollment.status,
                    });
                }

                if (consumesSeat) {
                    activeCount += 1;
                }
                if (consumesSectionSeat) {
                    sectionActiveCount += 1;
                }

                processedUserIds.add(Number(userId));
                successCount += 1;
                const user = userMap.get(Number(userId));
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: true,
                    message: existing ? 'Enrollment updated' : 'Enrolled successfully',
                });
            } catch (err) {
                failedCount += 1;
                const user = userMap.get(Number(userId));
                results.push({
                    rowNo: row.rowNo,
                    input: row.input,
                    userId: Number(userId),
                    username: user?.username || '',
                    fullName: getDisplayName(user),
                    success: false,
                    message: err?.message || 'Enrollment failed',
                });
            }
        }

        return NextResponse.json({
            success: true,
            course: {
                id: Number(course.id),
                name: String(course.title || ''),
            },
            summary: {
                totalRows: rows.length,
                successCount,
                failedCount,
                skippedCount,
            },
            results,
        });
    } catch (err) {
        console.error('[enrollments/batch/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

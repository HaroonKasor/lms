import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    evaluateLearnWindow,
    evaluateRegisterWindow,
    getCourseCompatMaps,
    getSectionCompatMaps,
    listContents,
} from '@/lib/server/compat-db';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization, listUserRoleCodes, resolveUserId } from '@/lib/server/enterprise-context';
import { createAdminNotification, createNotification } from '@/lib/server/notifications';
import { hasMailConfig, sendEnrollmentSuccessEmail } from '@/lib/server/mailer';
import {
    buildPrerequisiteBlockedMessage,
    findMissingPrerequisites,
    missingCourseSummaries,
    resolvePrerequisiteCourses,
} from '@/lib/server/enrollment-rules';
import {
    resolveEffectiveCertificateConfig,
    resolveEnrollmentSectionId,
} from '@/lib/server/section-runtime';
import { evaluateEnrollmentLearningAccess } from '@/lib/server/learning-access';
import { enrollInRound } from '@/lib/design-gaps/enrollment-service';
import { enrollInAuthoringRound } from '@/lib/course-authoring/service';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { resolveLegacyStatus } from '@/lib/server/enrollment-status';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { lockCompletionEnrollment, recordCompletionNotification, recordCourseCompleted } from '@/lib/server/learning-db';
import { isProgressContentionError, isRetryableProgressError, PROGRESS_BUSY_MESSAGE, withDeadlockRetry } from '@/lib/server/db-retry';
import { progressUnavailableResponse } from '@/lib/question-bank/errors';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { likeLiteral } from '@/lib/server/like';
import {
    ENROLLMENT_EXTRA_COURSE_SELECT,
    ENROLLMENT_EXTRA_SELECT,
    enrollmentExtras,
    loadCompletedMediaItems,
} from '@/lib/server/enrollment-extras';

const ENROLLMENT_STATUS_RANK = {
    COMPLETED: 5,
    LEARNING: 4,
    APPROVED: 3,
    PENDING: 2,
    FAILED: 1,
    SUSPENDED: 1,
    CANCELLED: 0,
    REJECTED: 0,
};

// DB statuses a completed progress row must not override.
const TERMINAL_DB_STATUSES = new Set(['rejected', 'suspended', 'cancelled']);
// A learner cannot PATCH progress or status on these.
const LEARNER_LOCKED_STATUSES = new Set(['REJECTED', 'SUSPENDED', 'CANCELLED']);
const ENROLLMENT_DB_STATUSES = new Set(['enrolled', 'in_progress', 'completed', 'dropped', 'cancelled', 'pending', 'rejected', 'suspended']);

const SAFE_ENROLLMENT_SELECT = {
    id: true,
    userId: true,
    courseId: true,
    cohort_id: true,
    organization_id: true,
    status: true,
    progressPercent: true,
    enrolledAt: true,
    startedAt: true,
    completedAt: true,
    lastActivityAt: true,
    learningStartAt: true,
    learningEndAt: true,
    ...ENROLLMENT_EXTRA_SELECT,
    organization_users: {
        select: {
            users: {
                select: {
                    id: true,
                    // No username / email in enrollment payloads (QA round 2 F15).
                    profile: {
                        select: {
                            firstName: true,
                            lastName: true,
                            avatarUrl: true,
                        },
                    },
                },
            },
        },
    },
    courses: {
        select: {
            id: true,
            title: true,
            categoryId: true,
            hasCertificate: true,
            certificateMode: true,
            requiresApproval: true,
            authoringType: true,
            authoringCertificate: true,
            autoApproveCertificate: true,
            ...ENROLLMENT_EXTRA_COURSE_SELECT,
            quizzes: { select: { id: true } },
            categories: { select: { id: true, name: true, slug: true } },
            sections: {
                select: {
                    id: true,
                    courseId: true,
                    assetId: true,
                    title: true,
                    orderNo: true,
                    sectionType: true,
                    isActive: true,
                    isPublic: true,
                    isPreview: true,
                    maxLearner: true,
                    asset: {
                        select: {
                            id: true,
                            organization_id: true,
                            assetType: true,
                            title: true,
                            storagePath: true,
                            publicUrl: true,
                            metadataJson: true,
                            uploadedAt: true,
                        },
                    },
                },
                orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
            },
        },
    },
    certificates: {
        select: {
            id: true,
            verifyCode: true,
            recipientName: true,
            status: true,
            certificateUrl: true,
            issuedAt: true,
        },
    },
    learning_progress: {
        select: {
            id: true,
            sectionId: true,
            status: true,
            progressPercent: true,
            success: true,
            completion: true,
            scoreRaw: true,
            scoreScaled: true,
        },
        orderBy: { id: 'desc' },
        take: 10,
    },
    quiz_attempts: {
        select: {
            id: true,
            score: true,
            passed: true,
            submittedAt: true,
        },
        orderBy: [{ passed: 'desc' }, { score: 'desc' }, { submittedAt: 'desc' }],
        take: 5,
    },
};

const ENROLLMENT_ERROR_MESSAGES = {
    ROUND_FULL: 'รอบเรียนเต็มแล้ว',
    ENROLLMENT_CLOSED: 'ปิดรับสมัครแล้ว',
    REGISTRATION_CLOSED: 'ปิดรับสมัครแล้ว',
    NOT_OPEN_YET: 'ยังไม่ถึงเวลาเปิดรับสมัคร',
    ALREADY_ENROLLED: 'คุณลงทะเบียนหลักสูตรนี้แล้ว',
    APPROVAL_REQUIRED: 'การลงทะเบียนนี้ต้องรอการอนุมัติ',
    EXPIRED: 'สิทธิ์การลงทะเบียนหมดอายุแล้ว',
    COURSE_INACTIVE: 'หลักสูตรนี้ไม่เปิดให้ลงทะเบียน',
    ROUND_INACTIVE: 'รอบเรียนนี้ไม่เปิดให้ลงทะเบียน',
    USER_INACTIVE: 'บัญชีผู้ใช้ยังไม่เปิดใช้งาน',
    GROUP_RESTRICTED: 'คุณไม่มีสิทธิ์ลงทะเบียนรอบเรียนนี้',
    PREREQUISITES_MISSING: 'กรุณาเรียนหลักสูตรที่กำหนดให้ครบก่อนลงทะเบียน',
    LEARN_WINDOW_EXPIRED: 'หมดระยะเวลาเรียนแล้ว',
    ENROLLMENT_NOT_FOUND: 'ไม่พบการลงทะเบียน',
    ENROLLMENT_REJECTED: 'คำขอลงทะเบียนนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลเพื่อขอเปิดสิทธิ์ใหม่',
    ENROLLMENT_SUSPENDED: 'การลงทะเบียนของคุณถูกระงับ',
    ENROLLMENT_BUSY: 'มีผู้ลงทะเบียนพร้อมกันจำนวนมาก กรุณาลองใหม่อีกครั้ง',
};

function enrollmentErrorMessage(code, fallback = 'ไม่สามารถลงทะเบียนได้') {
    return ENROLLMENT_ERROR_MESSAGES[code] || fallback;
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

function toProgressNumber(progressPercent) {
    const n = Number(progressPercent || 0);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, Math.round(n)));
}

function toOptionalScoreNumber(value) {
    if (value == null || value === '') return null;
    // Prisma returns Decimal columns (scoreRaw, scoreScaled, quizAttempt.score)
    // as Decimal.js instances. Number(decimal) = NaN because decimal.js lacks
    // [Symbol.toPrimitive]. Coerce via .toNumber()/.toString() so the
    // Training Results page can render real score values.
    let raw = value;
    if (raw && typeof raw === 'object') {
        if (typeof raw.toNumber === 'function') {
            try { raw = raw.toNumber(); } catch { raw = raw.toString?.() ?? raw; }
        } else if (typeof raw.toString === 'function') {
            raw = raw.toString();
        }
    }
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

function toScorePercentFromProgress(row = null) {
    if (!row || typeof row !== 'object') return null;
    const raw = toOptionalScoreNumber(row?.scoreRaw);
    const scaled = toOptionalScoreNumber(row?.scoreScaled);
    if (scaled !== null && (raw === null || raw > 100)) return Math.max(0, Math.min(100, scaled <= 1 ? scaled * 100 : scaled));

    if (raw !== null) {
        if (raw > 100 && scaled === null) return null;
        return Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw));
    }

    if (scaled !== null) return Math.max(0, Math.min(100, scaled <= 1 ? scaled * 100 : scaled));

    return null;
}

function pickScoreProgressRow(progressRows = []) {
    if (!Array.isArray(progressRows) || progressRows.length === 0) return null;
    return progressRows.find((row) => {
        const percent = toScorePercentFromProgress(row);
        // Only count real graded attempts. Video-lesson runtimes occasionally
        // write scoreRaw: 0 from a bootstrap xAPI statement, which would
        // otherwise drag the enrollment's displayed score down to 0%.
        return percent !== null && (percent > 0 || row?.success === true);
    }) || null;
}

function normalizeThumbnail(thumbnail) {
    const value = String(thumbnail || '').trim();
    if (!value) return '/course.png';
    if (value.startsWith('data:image/')) return value;
    if (value.startsWith('http://') || value.startsWith('https://')) return value;
    if (value.startsWith('/api/uploads/image?file=')) return value;
    if (value.startsWith('api/uploads/image?file=')) return `/${value}`;
    const uploadPathMatch = value.match(/(?:^https?:\/\/[^/]+)?\/?uploads\/courses\/([^/?#]+)/i);
    if (uploadPathMatch?.[1]) {
        return `/api/uploads/image?file=${encodeURIComponent(uploadPathMatch[1])}`;
    }
    if (value.startsWith('/')) return value;
    if (value.startsWith('uploads/')) return `/${value}`;
    return '/course.png';
}

function toDbStatus(status) {
    const value = String(status || '').toUpperCase();
    if (value === 'COMPLETED') return 'completed';
    if (value === 'LEARNING' || value === 'IN_PROGRESS' || value === 'APPROVED') return 'in_progress';
    if (value === 'PENDING') return 'enrolled';
    if (value === 'FAILED' || value === 'DROPPED') return 'dropped';
    if (value === 'CANCELLED') return 'cancelled';
    if (value === 'REJECTED') return 'rejected';
    if (value === 'SUSPENDED') return 'suspended';
    return 'in_progress';
}

function toVirtualAssetFromContent(content) {
    if (!content) return null;

    const contentId = String(content.id || '').trim();
    if (!contentId) return null;

    const entryPoint = String(content.entryPoint || '').trim().replace(/^\/+/, '');
    const uploadedAt = content.uploadedAt || new Date().toISOString();

    return {
        id: null,
        title: String(content.title || 'Learning Content').trim(),
        assetType: 'xapi',
        storagePath: `content/${contentId}`,
        publicUrl: entryPoint ? `/${entryPoint}` : null,
        metadataJson: {
            kind: 'content',
            contentId,
            title: String(content.title || '').trim(),
            type: String(content.type || 'tincan').trim() || 'tincan',
            fileName: String(content.fileName || '').trim(),
            entryPoint,
            status: String(content.status || 'active').trim(),
            activities: Array.isArray(content.activities) ? content.activities : [],
            completionPolicy: content.completionPolicy ?? null,
            packageConfig: content.packageConfig ?? null,
            uploadedAt,
        },
        uploadedAt,
    };
}

function normalizeSection(section, sectionSettingsBySectionId = {}) {
    if (!section) return null;

    const metadata = section?.asset?.metadataJson && typeof section.asset.metadataJson === 'object'
        ? section.asset.metadataJson
        : {};
    const sectionKey = String(section?.id || '').trim();
    const settings = sectionSettingsBySectionId?.[sectionKey] || {};

    return {
        ...section,
        sectionType: String(section.sectionType || '').toUpperCase(),
        registerDateFrom: String(settings?.registerDateFrom || '').trim(),
        registerDateTo: String(settings?.registerDateTo || '').trim(),
        registerUnlimit: Boolean(settings?.registerUnlimit),
        learnDateTo: String(settings?.learnDateTo || '').trim(),
        learnDateUnlimit: settings?.learnDateUnlimit !== false,
        autoApprove: typeof settings?.autoApprove === 'boolean' ? settings.autoApprove : null,
        groups: normalizeEnrollmentRoleCodes(settings?.groups || []).join(','),
        asset: section.asset
            ? {
                ...section.asset,
                metadataJson: metadata,
            }
            : null,
    };
}

function pickPrimarySection(sections = []) {
    if (!Array.isArray(sections) || sections.length === 0) return null;
    const sorted = [...sections].sort((a, b) => {
        const assetScoreA = a?.asset ? 1 : 0;
        const assetScoreB = b?.asset ? 1 : 0;
        if (assetScoreB !== assetScoreA) return assetScoreB - assetScoreA;

        const activeScoreA = a?.isActive ? 1 : 0;
        const activeScoreB = b?.isActive ? 1 : 0;
        if (activeScoreB !== activeScoreA) return activeScoreB - activeScoreA;

        const orderA = Number(a?.orderNo || 0);
        const orderB = Number(b?.orderNo || 0);
        if (orderA !== orderB) return orderA - orderB;

        return Number(a?.id || 0) - Number(b?.id || 0);
    });
    return sorted[0] || null;
}

function normalizeEnrollmentCourse(
    enrollment,
    compatMaps = {},
    contentById = new Map(),
    reviewSummaryByCourseId = {},
    sectionSettingsBySectionId = {}
) {
    if (!enrollment?.courses) return enrollment;
    const courseKey = String(enrollment.courses.id);
    const normalizedEnrollmentId = Number(enrollment?.id || 0);
    const normalizedCourseId = Number(enrollment?.courseId || enrollment?.courses?.id || 0);
    const thumbnailByCourseId = compatMaps?.thumbnailByCourseId || {};
    const contentByCourseId = compatMaps?.contentByCourseId || {};
    const mappedContentId = String(contentByCourseId?.[courseKey] || '').trim() || null;
    const mappedContent = mappedContentId ? (contentById.get(mappedContentId) || null) : null;

    const availableSections = Array.isArray(enrollment?.courses?.sections) ? enrollment.courses.sections : [];
    const learningProgressRows = Array.isArray(enrollment?.learning_progress)
        ? enrollment.learning_progress
        : [];
    const selectedSectionId = resolveEnrollmentSectionId({
        explicitSectionId: enrollment?.sectionId,
        learningProgressRows,
        availableSections,
    });
    const selectedSection = selectedSectionId
        ? availableSections.find((item) => Number(item?.id || 0) === Number(selectedSectionId))
        : null;
    const primarySection = selectedSection || pickPrimarySection(availableSections);
    let section = normalizeSection(primarySection, sectionSettingsBySectionId);

    const virtualAsset = toVirtualAssetFromContent(mappedContent);
    if (virtualAsset) {
        if (section) {
            if (!section.asset) {
                section = {
                    ...section,
                    asset: virtualAsset,
                };
            }
        } else {
            section = {
                id: null,
                courseId: enrollment.courses.id,
                assetId: null,
                title: virtualAsset.title || enrollment.courses.title || 'Learning Content',
                orderNo: 1,
                sectionType: 'TINCAN',
                isActive: true,
                isPublic: false,
                maxLearner: null,
                asset: virtualAsset,
            };
        }
    }

    const profile = enrollment?.organization_users?.users?.profile || null;
    const firstName = String(profile?.firstName || '').trim();
    const lastName = String(profile?.lastName || '').trim();
    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || `User ${enrollment.userId}`;
    const sectionProgressRows = selectedSectionId
        ? learningProgressRows.filter((row) => Number(row?.sectionId || 0) === Number(selectedSectionId))
        : learningProgressRows;
    const latestProgressRow = (sectionProgressRows[0] || learningProgressRows[0] || null);
    const scoreProgressRow = pickScoreProgressRow(sectionProgressRows) || pickScoreProgressRow(learningProgressRows);
    const progressScorePercent = toScorePercentFromProgress(scoreProgressRow);
    // Fallback: when there's no numeric score on learning_progress (common
    // for video-only lessons or after the alert-parsing fix that stopped
    // treating threshold numbers as scores), use the best quiz attempt so
    // the Training Results "SCORE" column isn't stuck at "—".
    const quizAttemptsForEnrollment = Array.isArray(enrollment?.quiz_attempts)
        ? enrollment.quiz_attempts
        : [];
    let quizScorePercent = null;
    if (quizAttemptsForEnrollment.length > 0) {
        const candidate = quizAttemptsForEnrollment
            .map((attempt) => ({
                score: toOptionalScoreNumber(attempt?.score),
                passed: typeof attempt?.passed === 'boolean' ? attempt.passed : null,
            }))
            .filter((item) => item.score !== null)
            .sort((a, b) => {
                if (a.passed !== b.passed) return (b.passed ? 1 : 0) - (a.passed ? 1 : 0);
                return (b.score || 0) - (a.score || 0);
            })[0];
        if (candidate) {
            quizScorePercent = Math.max(0, Math.min(100, candidate.score));
        }
    }
    const scorePercent = progressScorePercent !== null ? progressScorePercent : quizScorePercent;
    const progressStatus = String(latestProgressRow?.status || '').toLowerCase();
    const progressPercent = Number(latestProgressRow?.progressPercent || 0);
    const progressSaysFailed =
        progressStatus === 'failed' ||
        latestProgressRow?.success === false ||
        latestProgressRow?.completion === false;
    const progressSaysCompleted =
        !progressSaysFailed &&
        !TERMINAL_DB_STATUSES.has(String(enrollment?.status || '').toLowerCase()) &&
        progressStatus === 'completed' &&
        (
            latestProgressRow?.success === true ||
            latestProgressRow?.completion === true ||
            (Number.isFinite(progressPercent) && progressPercent >= 100)
        );

    const effectiveEnrollment = progressSaysCompleted
        ? {
            ...enrollment,
            status: 'completed',
            progressPercent: 100,
            completedAt: enrollment?.completedAt || enrollment?.lastActivityAt || new Date().toISOString(),
        }
        : enrollment;

    const legacyStatus = resolveLegacyStatus(effectiveEnrollment, compatMaps?.autoApproveByCourseId || {});
    const courseAutoApprove = compatMaps?.autoApproveByCourseId?.[courseKey];
    const sectionAutoApprove = typeof section?.autoApprove === 'boolean' ? section.autoApprove : null;
    const effectiveAutoApprove = typeof sectionAutoApprove === 'boolean'
        ? sectionAutoApprove
        : (typeof courseAutoApprove === 'boolean' ? courseAutoApprove : true);
    const effectiveCertificate = resolveEffectiveCertificateConfig({
        courseHasCertificate: enrollment?.courses?.hasCertificate,
        courseCertificateMode: enrollment?.courses?.certificateMode,
        sectionId: selectedSectionId || section?.id || null,
        sectionSettingsBySectionId,
    });
    const courseSettings = compatMaps?.courseSettingsByCourseId?.[courseKey] || {};
    const courseReviewSummary = reviewSummaryByCourseId?.[courseKey] || {};
    const reviewCount = Number(courseReviewSummary?.reviewCount || 0);
    const averageRating = Number(courseReviewSummary?.averageRating || 0);
    const normalizedSections = (Array.isArray(enrollment?.courses?.sections) ? enrollment.courses.sections : [])
        .map((item) => normalizeSection(item, sectionSettingsBySectionId))
        .filter(Boolean);
    const normalizedDeliveryMode = String(courseSettings?.deliveryMode || '').trim().toLowerCase();
    const deliveryMode = ['self_learning', 'online_classroom', 'offline_classroom'].includes(normalizedDeliveryMode)
        ? normalizedDeliveryMode
        : (
            courseSettings?.onlineClassroom ? 'online_classroom'
                : courseSettings?.offlineClassroom ? 'offline_classroom'
                    : 'self_learning'
        );
    const isOnlineClassroom = deliveryMode === 'online_classroom';
    const isOfflineClassroom = deliveryMode === 'offline_classroom';
    const isSelfLearning = deliveryMode === 'self_learning';

    return {
        ...enrollment,
        id: Number.isInteger(normalizedEnrollmentId) && normalizedEnrollmentId > 0
            ? normalizedEnrollmentId
            : enrollment?.id,
        courseId: Number.isInteger(normalizedCourseId) && normalizedCourseId > 0
            ? normalizedCourseId
            : enrollment?.courseId,
        status: legacyStatus,
        progress: toProgressNumber(
            progressSaysCompleted
                ? 100
                : Math.max(
                    Number(enrollment.progressPercent || 0),
                    Number(latestProgressRow?.progressPercent || 0)
                )
        ),
        scoreRaw: scorePercent !== null ? Number(scorePercent.toFixed(2)) : null,
        scoreScaled: scorePercent !== null ? Number((scorePercent / 100).toFixed(4)) : null,
        scorePercent: scorePercent !== null ? Number(scorePercent.toFixed(2)) : null,
        sectionId: selectedSectionId || section?.id || null,
        learner: {
            userId: Number(enrollment.userId),
            firstName,
            lastName,
            fullName,
        },
        course: {
            ...enrollment.courses,
            sections: normalizedSections,
            name: enrollment.courses.title || '',
            detail: '',
            category: enrollment.courses.categories?.name || '',
            categoryId: enrollment.courses.categoryId ?? null,
            certificate: effectiveCertificate.required,
            certificateMode: effectiveCertificate.mode,
            autoCert: effectiveCertificate.mode === 'auto',
            autoApprove: effectiveAutoApprove,
            thumbnail: normalizeThumbnail(thumbnailByCourseId?.[courseKey]),
            tincanId: mappedContentId,
            instructorExperience: String(courseSettings?.instructorExperience || '').trim(),
            deliveryMode,
            selfLearning: isSelfLearning,
            onlineClassroom: isOnlineClassroom,
            offlineClassroom: isOfflineClassroom,
            liveChat: isOnlineClassroom ? Boolean(courseSettings?.liveChat) : false,
            collaborate: Boolean(courseSettings?.collaborate),
            tincanCondition: String(courseSettings?.tincanCondition || 'all_completed').trim() || 'all_completed',
            webboard: courseSettings?.webboard ?? null,
            prerequisites: Array.isArray(courseSettings?.prerequisites) ? courseSettings.prerequisites : [],
            reviewCount: Number.isFinite(reviewCount) && reviewCount > 0 ? reviewCount : 0,
            averageRating: Number.isFinite(averageRating) && averageRating > 0 ? Number(averageRating.toFixed(1)) : 0,
        },
        certificate: enrollment?.certificates
            ? {
                id: Number(enrollment.certificates.id || 0),
                verifyCode: String(enrollment.certificates.verifyCode || '').trim(),
                recipientName: String(enrollment.certificates.recipientName || '').trim(),
                status: String(enrollment.certificates.status || '').toUpperCase(),
                certificateUrl: String(enrollment.certificates.certificateUrl || '').trim(),
                issuedAt: enrollment.certificates.issuedAt || null,
            }
            : null,
        section,
    };
}

function getStatusRank(status) {
    const key = String(status || '').toUpperCase();
    return ENROLLMENT_STATUS_RANK[key] ?? -1;
}

function toTime(value) {
    const t = new Date(value || 0).getTime();
    return Number.isFinite(t) ? t : 0;
}

function selectPreferredEnrollment(current, candidate) {
    if (!current) return candidate;

    const currentRank = getStatusRank(current.status);
    const candidateRank = getStatusRank(candidate.status);
    if (candidateRank > currentRank) return candidate;
    if (candidateRank < currentRank) return current;

    const currentProgress = Number(current.progressPercent || 0);
    const candidateProgress = Number(candidate.progressPercent || 0);
    if (candidateProgress > currentProgress) return candidate;
    if (candidateProgress < currentProgress) return current;

    const currentUpdated = toTime(current.lastActivityAt || current.enrolledAt);
    const candidateUpdated = toTime(candidate.lastActivityAt || candidate.enrolledAt);
    if (candidateUpdated > currentUpdated) return candidate;
    if (candidateUpdated < currentUpdated) return current;

    return Number(candidate.id || 0) > Number(current.id || 0) ? candidate : current;
}

function collapseEnrollmentsByCourse(enrollments = []) {
    const byCourse = new Map();
    for (const enrollment of enrollments) {
        const courseId = Number(enrollment?.courseId || enrollment?.courses?.id || 0);
        if (!Number.isInteger(courseId) || courseId <= 0) continue;
        const prev = byCourse.get(courseId);
        byCourse.set(courseId, selectPreferredEnrollment(prev, enrollment));
    }

    return Array.from(byCourse.values()).sort((a, b) => {
        const aTime = toTime(a?.lastActivityAt || a?.enrolledAt);
        const bTime = toTime(b?.lastActivityAt || b?.enrolledAt);
        return bTime - aTime;
    });
}

function collectSectionIds(enrollments = []) {
    const ids = new Set();
    for (const enrollment of enrollments || []) {
        const selectedSectionId = Number(enrollment?.section?.id || enrollment?.sectionId || 0);
        if (Number.isInteger(selectedSectionId) && selectedSectionId > 0) {
            ids.add(selectedSectionId);
        }
        const progressRows = Array.isArray(enrollment?.learning_progress) ? enrollment.learning_progress : [];
        for (const row of progressRows) {
            const progressSectionId = Number(row?.sectionId || 0);
            if (Number.isInteger(progressSectionId) && progressSectionId > 0) ids.add(progressSectionId);
        }
        const sections = Array.isArray(enrollment?.courses?.sections) ? enrollment.courses.sections : [];
        for (const section of sections) {
            const sectionId = Number(section?.id || 0);
            if (Number.isInteger(sectionId) && sectionId > 0) ids.add(sectionId);
        }
    }
    return Array.from(ids);
}

function isSameSessionUser(userKey, session) {
    const raw = String(userKey || '').trim();
    if (!raw) return true;

    const asNumber = Number(raw);
    if (Number.isInteger(asNumber) && asNumber > 0) {
        return asNumber === Number(session?.uid || 0);
    }

    const normalized = raw.toLowerCase();
    return normalized === String(session?.user?.username || '').toLowerCase()
        || normalized === String(session?.user?.email || '').toLowerCase();
}

function resolveDisplayName(user) {
    const first = String(user?.profile?.firstName || '').trim();
    const last = String(user?.profile?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || String(user?.username || '').trim() || String(user?.email || '').trim() || 'Learner';
}

function getAppBaseUrl() {
    const primary = String(process.env.NEXT_PUBLIC_APP_URL || '').trim();
    if (primary) return primary.replace(/\/+$/, '');
    const fallback = String(process.env.APP_URL || '').trim();
    if (fallback) return fallback.replace(/\/+$/, '');
    return 'http://localhost:8080';
}

async function buildContentMapForEnrollments(enrollments = [], compatMaps = {}) {
    const contentByCourseId = compatMaps?.contentByCourseId || {};
    const contentIds = Array.from(
        new Set(
            (enrollments || [])
                .map((enrollment) => contentByCourseId[String(enrollment?.courses?.id || '')])
                .map((value) => String(value || '').trim())
                .filter(Boolean)
        )
    );

    if (contentIds.length === 0) return new Map();

    const contents = await listContents();
    const sourceMap = new Map((contents || []).map((content) => [String(content.id || '').trim(), content]));
    const result = new Map();
    for (const id of contentIds) {
        if (sourceMap.has(id)) {
            result.set(id, sourceMap.get(id));
        }
    }
    return result;
}

async function buildReviewSummaryByCourse(courseIds = []) {
    const normalizedIds = Array.from(
        new Set(
            (courseIds || [])
                .map((value) => Number(value))
                .filter((value) => Number.isInteger(value) && value > 0)
        )
    );
    if (normalizedIds.length === 0) return {};

    const grouped = await prisma.course_reviews.groupBy({
        by: ['course_id'],
        where: {
            course_id: { in: normalizedIds },
            is_public: true,
        },
        _count: { _all: true },
        _avg: { rating: true },
    });

    return Object.fromEntries(
        grouped.map((row) => {
            const courseId = Number(row?.course_id || 0);
            const count = Number(row?._count?._all || 0);
            const average = Number(row?._avg?.rating || 0);
            return [
                String(courseId),
                {
                    reviewCount: Number.isFinite(count) && count > 0 ? count : 0,
                    averageRating: Number.isFinite(average) && average > 0 ? Number(average.toFixed(1)) : 0,
                },
            ];
        })
    );
}

export async function POST(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;
        const { userId = 'anonymous', courseId, sectionId } = body;
        const hasRequestedUser =
            userId !== undefined
            && userId !== null
            && String(userId).trim() !== ''
            && String(userId).trim().toLowerCase() !== 'anonymous';

        if (!courseId) {
            return NextResponse.json({ error: 'courseId is required' }, { status: 400 });
        }
        const numericCourseId = parseInt(courseId, 10);
        if (!Number.isInteger(numericCourseId) || numericCourseId <= 0) {
            return NextResponse.json({ error: 'Invalid courseId' }, { status: 400 });
        }

        let numericUserId = session.uid;
        if (hasRequestedUser) {
            const resolved = await resolveUserId(userId);
            if (!resolved) {
                return NextResponse.json({ error: 'User not found' }, { status: 404 });
            }
            if (!session.isAdmin && Number(resolved) !== Number(session.uid)) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
            numericUserId = resolved;
        }

        const cohortId = Number(body.cohortId);
        if (Number.isInteger(cohortId) && cohortId > 0) {
            const authoredCourse = await prisma.course.findFirst({
                where: { id: numericCourseId, organization_id: organizationId },
                select: { authoringType: true },
            });
            const enroll = authoredCourse?.authoringType ? enrollInAuthoringRound : enrollInRound;
            const result = await enroll({
                prisma,
                organizationId,
                userId: numericUserId,
                courseId: numericCourseId,
                cohortId,
            });
            if (result.error) {
                return NextResponse.json(
                    {
                        error: {
                            code: result.error,
                            message: enrollmentErrorMessage(result.error),
                        },
                    },
                    { status: 409 }
                );
            }
            if (result.pending !== undefined) {
                return NextResponse.json({ success: true, enrollment: result.enrollment });
            }
            return NextResponse.json({ success: true, enrollment: result.enrollment });
        }

        const existingEnrollment = await prisma.enrollment.findUnique({
            where: {
                userId_courseId_organization_id: {
                    userId: numericUserId,
                    courseId: numericCourseId,
                    organization_id: organizationId,
                },
            },
            select: { id: true, status: true },
        });
        const existingStatus = String(existingEnrollment?.status || '').toLowerCase();
        const hasActiveExistingEnrollment = Boolean(
            existingEnrollment && !['dropped', 'cancelled'].includes(existingStatus)
        );
        const shouldReactivateEnrollment = Boolean(
            existingEnrollment && ['dropped', 'cancelled'].includes(existingStatus)
        );
        const course = await prisma.course.findFirst({
            where: {
                id: numericCourseId,
                organization_id: organizationId,
            },
            select: { id: true, title: true, maxEnrollment: true, requiresApproval: true },
        });
        if (!course) {
            return NextResponse.json({ error: 'Course not found' }, { status: 404 });
        }
        const courseCompatMaps = await getCourseCompatMaps([course.id]);
        const courseAutoApprove = courseCompatMaps?.autoApproveByCourseId?.[String(course.id)] !== false;
        const courseSettings = courseCompatMaps?.courseSettingsByCourseId?.[String(course.id)] || {};
        const prerequisiteCourses = await resolvePrerequisiteCourses({
            organizationId,
            prerequisites: courseSettings?.prerequisites || [],
            excludeCourseId: course.id,
        });
        if (prerequisiteCourses.length > 0 && !hasActiveExistingEnrollment) {
            const missingPrerequisites = await findMissingPrerequisites({
                userId: numericUserId,
                organizationId,
                prerequisiteCourses,
            });
            if (missingPrerequisites.length > 0) {
                return NextResponse.json(
                    {
                        error: {
                            code: 'PREREQUISITES_MISSING',
                            message: enrollmentErrorMessage('PREREQUISITES_MISSING', buildPrerequisiteBlockedMessage(missingPrerequisites)),
                        },
                        missingCourses: missingCourseSummaries(missingPrerequisites),
                    },
                    { status: 409 }
                );
            }
        }
        let effectiveAutoApprove = !course.requiresApproval && courseAutoApprove;

        if (!session.isAdmin) {
            const courseWindow = evaluateRegisterWindow(courseSettings);
            if (!courseWindow.allowed) {
                const message = courseWindow.reason === 'not_open_yet'
                    ? 'ยังไม่ถึงช่วงเปิดลงทะเบียนของหลักสูตรนี้'
                    : 'ปิดรับลงทะเบียนหลักสูตรนี้แล้ว';
                return NextResponse.json({ error: message }, { status: 400 });
            }
        }

        let validatedSection = null;
        let sectionSettingsBySectionId = {};

        if (sectionId) {
            const numericSectionId = parseInt(sectionId, 10);
            if (!Number.isInteger(numericSectionId) || numericSectionId <= 0) {
                return NextResponse.json({ error: 'Invalid sectionId' }, { status: 400 });
            }
            const section = await prisma.section.findUnique({
                where: { id: numericSectionId },
                select: { id: true, courseId: true, maxLearner: true, isActive: true },
            });
            if (!section) {
                return NextResponse.json({ error: 'Section not found' }, { status: 404 });
            }
            if (Number(section.courseId) !== Number(course.id)) {
                return NextResponse.json({ error: 'Section does not belong to this course' }, { status: 400 });
            }
            if (section.isActive === false) {
                return NextResponse.json({ error: 'Section is inactive' }, { status: 400 });
            }

            const sectionCompatMaps = await getSectionCompatMaps([section.id]);
            sectionSettingsBySectionId = sectionCompatMaps?.sectionSettingsBySectionId || {};
            const sectionSettings = sectionSettingsBySectionId?.[String(section.id)] || {};

            if (!session.isAdmin) {
                const sectionRegisterWindow = evaluateRegisterWindow(sectionSettings);
                if (!sectionRegisterWindow.allowed) {
                    const message = sectionRegisterWindow.reason === 'not_open_yet'
                        ? 'ยังไม่ถึงช่วงเปิดลงทะเบียนของ Section นี้'
                        : 'ปิดรับลงทะเบียน Section นี้แล้ว';
                    return NextResponse.json({ error: message }, { status: 400 });
                }

                const sectionLearnWindow = evaluateLearnWindow(sectionSettings);
                if (!sectionLearnWindow.allowed) {
                    return NextResponse.json({ error: 'หมดระยะเวลาเรียนของ Section นี้แล้ว' }, { status: 400 });
                }
            }

            const sectionMaxLearner = Number(section.maxLearner || 0);
            const hasSectionCapacity = Number.isFinite(sectionMaxLearner) && sectionMaxLearner > 0;
            const isSectionUnlimited = isTruthyFlag(sectionSettings?.registerUnlimit)
                || isTruthyFlag(sectionSettings?.maxLearnerUnlimit)
                || !hasSectionCapacity;
            if (sectionMaxLearner > 0 && !isSectionUnlimited && !hasActiveExistingEnrollment) {
                const reservedSeats = await prisma.learningProgress.findMany({
                    where: {
                        sectionId: section.id,
                        enrollments: {
                            organization_id: organizationId,
                            status: { notIn: ['dropped', 'cancelled'] },
                        },
                    },
                    distinct: ['enrollmentId'],
                    select: { enrollmentId: true },
                });
                if (reservedSeats.length >= sectionMaxLearner) {
                    return NextResponse.json({ error: 'Section is full' }, { status: 400 });
                }
            }

            validatedSection = section;
        }

        if (!validatedSection?.id && (sectionId === undefined || sectionId === null || sectionId === '')) {
            const fallbackSection = await prisma.section.findFirst({
                where: {
                    courseId: course.id,
                    isActive: true,
                },
                orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
                select: { id: true, courseId: true, maxLearner: true, isActive: true },
            });

            if (fallbackSection?.id) {
                const sectionCompatMaps = await getSectionCompatMaps([fallbackSection.id]);
                const fallbackSectionSettings = sectionCompatMaps?.sectionSettingsBySectionId?.[String(fallbackSection.id)] || {};
                sectionSettingsBySectionId = {
                    ...(sectionSettingsBySectionId || {}),
                    ...(sectionCompatMaps?.sectionSettingsBySectionId || {}),
                };

                if (!session.isAdmin) {
                    const sectionRegisterWindow = evaluateRegisterWindow(fallbackSectionSettings);
                    if (!sectionRegisterWindow.allowed) {
                        const message = sectionRegisterWindow.reason === 'not_open_yet'
                            ? 'ยังไม่ถึงช่วงเปิดลงทะเบียนของ Section นี้'
                            : 'ปิดรับลงทะเบียน Section นี้แล้ว';
                        return NextResponse.json({ error: message }, { status: 400 });
                    }

                    const sectionLearnWindow = evaluateLearnWindow(fallbackSectionSettings);
                    if (!sectionLearnWindow.allowed) {
                        return NextResponse.json({ error: 'หมดระยะเวลาเรียนของ Section นี้แล้ว' }, { status: 400 });
                    }
                }

                const sectionMaxLearner = Number(fallbackSection.maxLearner || 0);
                const hasSectionCapacity = Number.isFinite(sectionMaxLearner) && sectionMaxLearner > 0;
                const isSectionUnlimited = isTruthyFlag(fallbackSectionSettings?.registerUnlimit)
                    || isTruthyFlag(fallbackSectionSettings?.maxLearnerUnlimit)
                    || !hasSectionCapacity;

                if (sectionMaxLearner > 0 && !isSectionUnlimited && !hasActiveExistingEnrollment) {
                    const reservedSeats = await prisma.learningProgress.findMany({
                        where: {
                            sectionId: fallbackSection.id,
                            enrollments: {
                                organization_id: organizationId,
                                status: { notIn: ['dropped', 'cancelled'] },
                            },
                        },
                        distinct: ['enrollmentId'],
                        select: { enrollmentId: true },
                    });
                    if (reservedSeats.length >= sectionMaxLearner) {
                        return NextResponse.json({ error: 'Section is full' }, { status: 400 });
                    }
                }

                validatedSection = fallbackSection;
            }
        }

        if (validatedSection?.id) {
            const selectedSectionSettings = sectionSettingsBySectionId?.[String(validatedSection.id)] || {};
            if (typeof selectedSectionSettings?.autoApprove === 'boolean') {
                effectiveAutoApprove = selectedSectionSettings.autoApprove;
            }
        }

        const shouldUpgradePendingEnrollment = Boolean(
            existingEnrollment && existingStatus === 'enrolled' && effectiveAutoApprove
        );

        const targetRoleCodes = normalizeEnrollmentRoleCodes(
            await listUserRoleCodes(numericUserId, organizationId)
        );
        const allowedRoleCodes = getAllowedRoleCodesForSection(
            validatedSection?.id,
            sectionSettingsBySectionId
        );
        if (!canRoleEnroll(targetRoleCodes, allowedRoleCodes)) {
            return NextResponse.json(
                {
                    error: `Role ${targetRoleCodes.join(', ')} is not allowed for this section. Allowed: ${allowedRoleCodes.join(', ')}`,
                },
                { status: 403 }
            );
        }

        const courseMaxEnrollment = Number(course.maxEnrollment || 0);
        const hasCourseCapacity = Number.isFinite(courseMaxEnrollment) && courseMaxEnrollment > 0;
        const isCourseUnlimited = isTruthyFlag(courseSettings?.registerUnlimit)
            || isTruthyFlag(courseSettings?.maxLearnerUnlimit)
            || !hasCourseCapacity;
        // When enrolling via a specific section, enforce section capacity only to avoid conflicting seat checks.
        const shouldCheckCourseCapacity = !validatedSection?.id;
        if (shouldCheckCourseCapacity && !isCourseUnlimited && !hasActiveExistingEnrollment) {
            const currentCount = await prisma.enrollment.count({
                where: {
                    organization_id: organizationId,
                    courseId: course.id,
                    status: { notIn: ['dropped', 'cancelled'] },
                },
            });
            if (currentCount >= courseMaxEnrollment) {
                return NextResponse.json({ error: 'Course is full' }, { status: 400 });
            }
        }

        const enrollment = await prisma.enrollment.upsert({
            where: {
                userId_courseId_organization_id: {
                    userId: numericUserId,
                    courseId: course.id,
                    organization_id: organizationId,
                },
            },
            update: (shouldReactivateEnrollment || shouldUpgradePendingEnrollment)
                ? {
                    status: effectiveAutoApprove ? 'in_progress' : 'pending',
                    progressPercent: 0,
                    startedAt: null,
                    completedAt: null,
                    lastActivityAt: null,
                }
                : {},
            create: {
                userId: numericUserId,
                courseId: course.id,
                organization_id: organizationId,
                status: effectiveAutoApprove ? 'in_progress' : 'pending',
                progressPercent: 0,
            },
            select: SAFE_ENROLLMENT_SELECT,
        });

        if (validatedSection?.id) {
            try {
                await prisma.learningProgress.upsert({
                    where: {
                        enrollmentId_sectionId: {
                            enrollmentId: enrollment.id,
                            sectionId: validatedSection.id,
                        },
                    },
                    update: {},
                    create: {
                        enrollmentId: enrollment.id,
                        courseId: course.id,
                        sectionId: validatedSection.id,
                        status: 'not_started',
                        progressPercent: 0,
                    },
                });
            } catch (progressErr) {
                console.error('[enrollments/POST] reserve section seat failed', progressErr);
            }
        }

        const compatMaps = await getCourseCompatMaps([enrollment.courses.id]);
        const sectionIds = collectSectionIds([enrollment]);
        const [contentById, reviewSummaryByCourseId, hydratedSectionCompatMaps] = await Promise.all([
            buildContentMapForEnrollments([enrollment], compatMaps),
            buildReviewSummaryByCourse([enrollment?.courses?.id]),
            getSectionCompatMaps(sectionIds),
        ]);
        const effectiveSectionSettings = {
            ...(sectionSettingsBySectionId || {}),
            ...(hydratedSectionCompatMaps?.sectionSettingsBySectionId || {}),
        };

        const isFirstActiveEnrollment = !hasActiveExistingEnrollment || shouldReactivateEnrollment || shouldUpgradePendingEnrollment;
        const shouldNotifyAdminForApproval = !effectiveAutoApprove && !session.isAdmin && !hasActiveExistingEnrollment;
        const shouldSendEnrollmentEmail = isFirstActiveEnrollment && hasMailConfig();
        let learner = null;

        if (shouldNotifyAdminForApproval || shouldSendEnrollmentEmail) {
            learner = await prisma.user.findUnique({
                where: { id: numericUserId },
                select: {
                    id: true,
                    email: true,
                    username: true,
                    profile: { select: { firstName: true, lastName: true } },
                },
            });
        }

        if (shouldSendEnrollmentEmail) {
            const learnerEmail = String(learner?.email || '').trim();
            if (learnerEmail) {
                const appBaseUrl = getAppBaseUrl();
                sendEnrollmentSuccessEmail({
                    to: learnerEmail,
                    learnerName: resolveDisplayName(learner),
                    courseName: String(course?.title || 'Course').trim(),
                    enrollmentStatus: String(enrollment?.status || '').trim().toLowerCase(),
                    learnUrl: `${appBaseUrl}/courses/${Number(course?.id || 0)}`,
                    myLearningUrl: `${appBaseUrl}/my-learning`,
                }).catch((mailErr) => {
                    console.error('[enrollments/POST] enrollment email failed', mailErr);
                });
            }
        }

        if (shouldNotifyAdminForApproval) {
            const learnerName = resolveDisplayName(learner);
            await createAdminNotification({
                organizationId,
                type: 'ENROLLMENT_APPROVAL_REQUESTED',
                title: 'Enrollment Approval Requested',
                message: `${learnerName} requested enrollment for "${String(course.title || 'Course').trim()}".`,
                payload: {
                    kind: 'enrollment_approval_requested',
                    enrollmentId: Number(enrollment.id || 0),
                    courseId: Number(course.id || 0),
                    userId: Number(numericUserId || 0),
                    actionUrl: '/admin-dashboard/learn/enrollment',
                },
                severity: 'info',
                category: 'COURSE',
                createdBy: session.uid,
            });
        }

        return NextResponse.json({
            success: true,
            enrollment: normalizeEnrollmentCourse(
                enrollment,
                compatMaps,
                contentById,
                reviewSummaryByCourseId,
                effectiveSectionSettings
            ),
        });
    } catch (err) {
        // Only our own coded errors pass through; a raw Prisma code such as
        // P2034 must never reach the client (QA round 2 F8).
        if (err?.code && /^[A-Z][A-Z_]+$/.test(String(err.code))) {
            const status = ['ROUND_FULL', 'REGISTRATION_CLOSED', 'ALREADY_ENROLLED', 'ENROLLMENT_REJECTED', 'ENROLLMENT_SUSPENDED', 'ENROLLMENT_BUSY'].includes(err.code) ? 409 : 400;
            return NextResponse.json({
                error: {
                    code: err.code,
                    message: enrollmentErrorMessage(err.code, err.message || 'ไม่สามารถลงทะเบียนได้'),
                    ...(err.field ? { field: err.field } : {}),
                },
                ...(err.missingCourses ? { missingCourses: err.missingCourses } : {}),
            }, { status });
        }
        if (err?.code === 'P2025') {
            return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
        }
        console.error('[enrollments/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function GET(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const sessionRole = String(session?.role || '').trim().toLowerCase();
        const organizationId = await ensureDefaultOrganization();

        const { searchParams } = new URL(request.url);
        const userId = searchParams.get('userId') || '';
        const courseId = searchParams.get('courseId');
        const roundId = searchParams.get('roundId');
        const statusFilter = String(searchParams.get('status') || '').trim().toLowerCase();
        const query = String(searchParams.get('q') || '').trim();
        const raw = searchParams.get('raw');
        const scope = String(searchParams.get('scope') || '').trim().toLowerCase();

        if (!session.isAdmin && !['learner', 'instructor'].includes(sessionRole)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const isInstructor = !session.isAdmin && sessionRole === 'instructor';
        if (!session.isAdmin && !isInstructor && userId && !isSameSessionUser(userId, session)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let numericUserId = session.uid;
        if ((session.isAdmin || isInstructor) && userId) {
            const resolved = await resolveUserId(userId);
            if (!resolved) return NextResponse.json([]);
            numericUserId = resolved;
        }
        const wantsAllUsers = !userId && ['all', 'organization', 'org'].includes(scope);
        const serverPaged = wantsAllUsers;
        const pageResult = parsePositiveInt(searchParams.get('page'), { fallback: 1, max: 1_000_000, field: 'page' });
        const pageSizeResult = parsePositiveInt(searchParams.get('pageSize'), { fallback: 25, max: 100, field: 'pageSize' });
        if (serverPaged && pageResult.error) return codedError(400, 'INVALID_PAGE', 'หน้าที่ขอไม่ถูกต้อง', 'page');
        if (serverPaged && pageSizeResult.error) return codedError(400, 'INVALID_PAGE_SIZE', 'ขนาดหน้าต้องอยู่ระหว่าง 1 ถึง 100', 'pageSize');
        if (serverPaged && courseId !== null && !/^\d{1,15}$/.test(courseId)) return codedError(400, 'INVALID_COURSE', 'รหัสหลักสูตรไม่ถูกต้อง', 'courseId');
        if (serverPaged && roundId !== null && !/^\d{1,15}$/.test(roundId)) return codedError(400, 'INVALID_ROUND', 'รหัสรอบเรียนไม่ถูกต้อง', 'roundId');
        if (serverPaged && statusFilter && !ENROLLMENT_DB_STATUSES.has(statusFilter)) return codedError(400, 'INVALID_STATUS', 'สถานะการลงทะเบียนไม่ถูกต้อง', 'status');
        if (serverPaged && query.length > 100) return codedError(400, 'INVALID_QUERY', 'คำค้นหาต้องไม่เกิน 100 ตัวอักษร', 'q');

        const where = { organization_id: organizationId };
        if (isInstructor) {
            // Staff can list learner enrolments only for courses they own. This
            // relation is part of the database predicate, never a UI filter.
            where.courses = { createdById: session.uid };
            if (userId) where.userId = numericUserId;
        } else if (!session.isAdmin) {
            where.userId = session.uid;
        } else if (userId) {
            where.userId = numericUserId;
        } else if (!wantsAllUsers) {
            // Default to "my enrollments" even for admin users unless admin pages explicitly request org scope.
            where.userId = session.uid;
        }
        if (courseId) where.courseId = Number(courseId);
        if (serverPaged && roundId) where.cohort_id = Number(roundId);
        if (serverPaged && statusFilter) where.status = statusFilter;
        if (serverPaged && query) {
            const literal = likeLiteral(query);
            where.AND = [{
                OR: [
                    { courses: { title: { contains: literal } } },
                    { organization_users: { users: { profile: { is: { OR: [
                        { firstName: { contains: literal } },
                        { lastName: { contains: literal } },
                    ] } } } } },
                ],
            }];
        }

        let enrollments = [];
        let total = null;
        try {
            const paging = serverPaged ? { skip: (pageResult.value - 1) * pageSizeResult.value, take: pageSizeResult.value } : {};
            [enrollments, total] = await Promise.all([prisma.enrollment.findMany({
                where,
                select: SAFE_ENROLLMENT_SELECT,
                orderBy: { enrolledAt: 'desc' },
                ...paging,
            }), serverPaged ? prisma.enrollment.count({ where }) : Promise.resolve(null)]);
        } catch (includeErr) {
            const code = String(includeErr?.code || '');
            const msg = String(includeErr?.message || '').toLowerCase();
            const shouldFallback =
                code === 'P2021' || // missing table
                code === 'P2022' || // missing column
                msg.includes('learning_progress');
            if (!shouldFallback) throw includeErr;

            enrollments = await prisma.enrollment.findMany({
                where,
                select: SAFE_ENROLLMENT_SELECT,
                orderBy: { enrolledAt: 'desc' },
                ...(serverPaged ? { skip: (pageResult.value - 1) * pageSizeResult.value, take: pageSizeResult.value } : {}),
            });
            if (serverPaged) total = await prisma.enrollment.count({ where });
        }

        const compatMaps = await getCourseCompatMaps(
            enrollments.map((enrollment) => enrollment?.courses?.id).filter(Boolean)
        );
        const normalized = enrollments.map((enrollment) => ({
            ...enrollment,
            status: resolveLegacyStatus(enrollment, compatMaps?.autoApproveByCourseId || {}),
        }));
        const collapsed = serverPaged || raw === '1' ? normalized : collapseEnrollmentsByCourse(normalized);

        const sectionIds = collectSectionIds(collapsed);
        const [contentById, reviewSummaryByCourseId, sectionCompatMaps, completedMedia] = await Promise.all([
            buildContentMapForEnrollments(collapsed, compatMaps),
            buildReviewSummaryByCourse(collapsed.map((enrollment) => enrollment?.courses?.id || enrollment?.courseId)),
            getSectionCompatMaps(sectionIds),
            loadCompletedMediaItems(prisma, collapsed),
        ]);
        // Why an enrolment was rejected or suspended (4c item 4), shown to its learner.
        const reasonIds = collapsed.filter((row) => ['rejected', 'suspended'].includes(String(row?.status || '').toLowerCase()) || ['REJECTED', 'SUSPENDED'].includes(String(row?.status || ''))).map((row) => row.id);
        const reasonRows = reasonIds.length ? await prisma.$queryRaw`SELECT id, status_reason AS statusReason FROM enrollments WHERE FIND_IN_SET(id, ${reasonIds.map((id) => Number(id)).join(',')})` : [];
        const reasonById = new Map(reasonRows.map((row) => [String(row.id), row.statusReason || null]));
        const items = collapsed.map((enrollment) => {
                const item = normalizeEnrollmentCourse(
                    enrollment,
                    compatMaps,
                    contentById,
                    reviewSummaryByCourseId,
                    sectionCompatMaps?.sectionSettingsBySectionId || {}
                );
                // The media item list is only an input for the clip count.
                const { mediaCourse: _mediaItems, ...course } = item?.course || {};
                const { mediaCourse: _rawMediaItems, ...courses } = item?.courses || {};
                return { ...item, course, courses, statusReason: reasonById.get(String(enrollment.id)) ?? null, ...enrollmentExtras(enrollment, completedMedia) };
        });
        return NextResponse.json(serverPaged
            ? { items, page: pageResult.value, pageSize: pageSizeResult.value, total: Number(total || 0) }
            : items);
    } catch (err) {
        if (err?.code === 'P2025') {
            return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
        }
        console.error('[enrollments/GET] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PATCH(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const sessionRole = String(session?.role || '').trim().toLowerCase();
        if (!session.isAdmin && !['learner', 'instructor'].includes(sessionRole)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
        const organizationId = session.organizationId || await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;
        const { id, status, progress } = body;

        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

        const enrollmentId = parseInt(id, 10);
        const existing = await prisma.enrollment.findUnique({
            where: { id: enrollmentId },
            select: { id: true, userId: true, courseId: true, status: true, progressPercent: true, completedAt: true },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
        }
        if (!session.isAdmin && Number(existing.userId) !== Number(session.uid)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const patchCompatMaps = await getCourseCompatMaps([existing.courseId]);
        const existingStatus = String(
            resolveLegacyStatus(existing, patchCompatMaps?.autoApproveByCourseId || {})
        ).toUpperCase();
        if (!session.isAdmin && existingStatus === 'PENDING') {
            return NextResponse.json({ error: 'Awaiting admin approval' }, { status: 403 });
        }
        if (!session.isAdmin && LEARNER_LOCKED_STATUSES.has(existingStatus)) {
            // Before REJECTED/SUSPENDED were mapped, they read as APPROVED and a
            // learner could PATCH them back to LEARNING.
            return NextResponse.json(
                { error: { code: 'INVALID_ENROLLMENT_STATUS', message: 'สถานะการลงทะเบียนนี้ไม่สามารถอัปเดตการเรียนได้' } },
                { status: 409 },
            );
        }
        const incomingStatus = status ? String(status).toUpperCase() : '';
        if (!session.isAdmin) {
            // QA round 2 F1: a learner could PATCH {status:"COMPLETED"} (or a
            // progress number) and get a verifiable certificate without
            // learning. Completion and progress now come only from server rules
            // (media player progress, quiz pass, xAPI when TinCan is enabled).
            // The one learner transition kept is "start learning".
            if (progress !== undefined && progress !== null) {
                return NextResponse.json(
                    { error: { code: 'PROGRESS_SERVER_ONLY', message: 'ความคืบหน้าบันทึกจากการเรียนจริงโดยระบบเท่านั้น' } },
                    { status: 403 },
                );
            }
            if (incomingStatus && incomingStatus !== 'LEARNING') {
                return NextResponse.json(
                    { error: { code: 'STATUS_SERVER_ONLY', message: 'ผู้เรียนเปลี่ยนสถานะการเรียนเองไม่ได้' } },
                    { status: 403 },
                );
            }
        }
        if (!session.isAdmin) {
            const access = await evaluateEnrollmentLearningAccess({ enrollmentId });
            if (!access?.allowed) {
                const reason = String(access?.reason || '');
                const mapped = {
                    COURSE_INACTIVE: 'Course is inactive',
                    SECTION_INACTIVE: 'Section is inactive',
                    LEARN_WINDOW_EXPIRED: 'Learning period expired',
                };
                return NextResponse.json(
                    { error: mapped[reason] || 'Learning access denied', reason },
                    { status: 403 }
                );
            }
        }

        const incomingProgress = session.isAdmin && progress !== undefined ? Number(progress) : undefined;
        const safeIncomingProgress = Number.isFinite(incomingProgress)
            ? Math.max(0, Math.min(100, incomingProgress))
            : undefined;
        const allowsCompletionDowngrade =
            incomingStatus === 'FAILED'
            || incomingStatus === 'PENDING'
            || incomingStatus === 'CANCELLED';
        const autoApprove = patchCompatMaps?.autoApproveByCourseId || {};
        const updateEnrollment = async (db, current) => {
            const statusBeforeUpdate = resolveLegacyStatus({ ...existing, ...current }, autoApprove);
            const wasCompleted = statusBeforeUpdate === 'COMPLETED';
            const isDowngradingCompleted = wasCompleted && allowsCompletionDowngrade;
            const shouldComplete = incomingStatus === 'COMPLETED' || (wasCompleted && !isDowngradingCompleted);
            const existingProgress = Number(current.progressPercent || 0);
            const data = {};

            if (shouldComplete) {
                data.status = 'completed';
                data.progressPercent = 100;
                if (!current.completedAt) data.completedAt = new Date();
            } else {
                if (incomingStatus) {
                    data.status = toDbStatus(incomingStatus);
                    if (incomingStatus === 'LEARNING') data.startedAt = new Date();
                }
                if (isDowngradingCompleted) data.completedAt = null;
                if (safeIncomingProgress !== undefined) {
                    const cappedProgress = Math.min(99, safeIncomingProgress);
                    data.progressPercent = isDowngradingCompleted ? cappedProgress : Math.max(existingProgress, cappedProgress);
                } else if (isDowngradingCompleted) {
                    data.progressPercent = Math.min(99, Math.max(0, existingProgress || 99));
                }
            }

            const select = { ...SAFE_ENROLLMENT_SELECT, cohorts: { select: { id: true, start_at: true, end_at: true } } };
            if (!session.isAdmin || shouldComplete) {
                const course = SAFE_ENROLLMENT_SELECT.courses.select;
                const sections = course.sections;
                select.courses = { select: {
                    ...course,
                    coverImagePath: false,
                    sections: { ...sections, select: { ...sections.select, asset: {
                        select: { ...sections.select.asset.select, storagePath: false, metadataJson: false },
                    } } },
                } };
                select.certificates = { select: { ...SAFE_ENROLLMENT_SELECT.certificates.select, certificateUrl: false } };
            }
            if (!session.isAdmin) {
                const where = { id: enrollmentId, userId: existing.userId };
                if (!wasCompleted && incomingStatus === 'LEARNING') {
                    // Recheck eligibility and set the first start time atomically.
                    const learningWhere = { ...where, status: { in: ['enrolled', 'in_progress'] }, completedAt: null };
                    const { count } = await db.enrollment.updateMany({
                        where: { ...learningWhere, startedAt: null },
                        data,
                    });
                    if (count === 0) {
                        await db.enrollment.updateMany({
                            where: { ...learningWhere, startedAt: { not: null } },
                            data: { status: 'in_progress' },
                        });
                    }
                }
                return db.enrollment.findUnique({ where, select });
            }
            return db.enrollment.update({ where: { id: enrollmentId }, data, select });
        };

        if (session.isAdmin && (incomingStatus || progress !== undefined)) {
            await writeAdminAudit({
                organizationId,
                actorUserId: session.uid,
                action: incomingStatus === 'COMPLETED' ? 'COMPLETE' : 'UPDATE',
                entity: 'ENROLLMENT',
                entityId: enrollmentId,
                message: 'Admin changed enrollment status/progress',
                details: { from: existingStatus, to: incomingStatus || null, progress: progress ?? null, learnerId: Number(existing.userId) },
                request: { path: '/api/enrollments', method: 'PATCH' },
            }).catch(() => console.error('[enrollments/PATCH] audit write failed'));
        }

        let enrollment;
        if (session.isAdmin) {
            try {
                enrollment = await withDeadlockRetry(() => prisma.$transaction(async (tx) => {
                    const current = await lockCompletionEnrollment(tx, enrollmentId);
                    if (!current) return null;

                    const updated = await updateEnrollment(tx, current);
                    if (current.status !== 'completed' && !current.completedAt && updated.status === 'completed') {
                        await requestCourseCertificate(tx, updated);
                        await issueAdminLegacyCertificate(tx, updated);
                        await recordCourseCompleted(tx, {
                            organizationId, enrollmentId: updated.id, courseId: updated.courseId,
                            userId: updated.userId, courseTitle: updated.courses?.title,
                        });
                    }
                    return updated;
                }, { isolationLevel: 'ReadCommitted' }), { isRetryable: isRetryableProgressError });
            } catch (error) {
                const unavailable = progressUnavailableResponse(error, 'enrollments/PATCH');
                if (unavailable) return unavailable;
                if (isProgressContentionError(error)) return codedError(409, 'PROGRESS_BUSY', PROGRESS_BUSY_MESSAGE);
                if (error?.code === 'P2025') return codedError(404, 'ENROLLMENT_NOT_FOUND', 'ไม่พบการลงทะเบียน');
                console.error('[enrollments/PATCH] update failed', { name: error?.name, code: error?.code });
                return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
            }
            if (!enrollment) return codedError(404, 'ENROLLMENT_NOT_FOUND', 'ไม่พบการลงทะเบียน');
        } else {
            try {
                enrollment = await updateEnrollment(prisma, existing);
            } catch (error) {
                const unavailable = progressUnavailableResponse(error, 'enrollments/PATCH');
                if (unavailable) return unavailable;
                if (isProgressContentionError(error)) return codedError(409, 'PROGRESS_BUSY', PROGRESS_BUSY_MESSAGE);
                console.error('[enrollments/PATCH] update failed', { name: error?.name, code: error?.code });
                return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
            }
            if (!enrollment) return codedError(404, 'ENROLLMENT_NOT_FOUND', 'ไม่พบการลงทะเบียน');
        }

        if (session.isAdmin && existingStatus === 'PENDING' && incomingStatus === 'APPROVED') {
            await createNotification({
                organizationId,
                type: 'ENROLLMENT_APPROVED',
                title: 'Enrollment Approved',
                message: `Your enrollment for "${String(
                    enrollment?.courses?.title || 'Course'
                ).trim()}" is approved. You can start learning now.`,
                payload: {
                    kind: 'enrollment_approved',
                    enrollmentId: Number(enrollment.id || 0),
                    courseId: Number(enrollment.courseId || 0),
                    actionUrl: `/courses/${Number(enrollment.courseId || 0)}`,
                },
                severity: 'info',
                category: 'COURSE',
                createdBy: session.uid,
                recipientUserIds: [Number(enrollment.userId || 0)],
            });
        }
        if (session.isAdmin && existingStatus === 'PENDING' && (incomingStatus === 'FAILED' || incomingStatus === 'CANCELLED' || incomingStatus === 'REJECTED')) {
            await createNotification({
                organizationId,
                type: 'ENROLLMENT_REJECTED',
                title: 'Enrollment Rejected',
                message: `Your enrollment for "${String(enrollment?.courses?.title || 'Course').trim()}" was rejected by admin.`,
                payload: {
                    kind: 'enrollment_rejected',
                    enrollmentId: Number(enrollment.id || 0),
                    courseId: Number(enrollment.courseId || 0),
                    courseName: String(enrollment?.courses?.title || 'Course').trim(),
                    actionUrl: '/my-learning',
                },
                severity: 'critical',
                category: 'COURSE',
                createdBy: session.uid,
                recipientUserIds: [Number(enrollment.userId || 0)],
            });
        }

        const updatedLegacyStatus = String(
            resolveLegacyStatus(enrollment, patchCompatMaps?.autoApproveByCourseId || {})
        ).toUpperCase();
        return NextResponse.json({
            success: true,
            enrollment: {
                ...enrollment,
                status: updatedLegacyStatus,
                progress: toProgressNumber(enrollment.progressPercent),
            },
        });
    } catch (err) {
        if (err?.code === 'P2025') {
            return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
        }
        console.error('[enrollments/PATCH] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

async function issueAdminLegacyCertificate(tx, enrollment) {
    const progress = await tx.learningProgress.findFirst({
        where: { enrollmentId: enrollment.id },
        orderBy: { id: 'desc' },
        select: { sectionId: true },
    });
    const sectionId = Number(progress?.sectionId) || null;
    const maps = sectionId ? await getSectionCompatMaps([sectionId], tx) : null;
    const config = resolveEffectiveCertificateConfig({
        courseHasCertificate: enrollment.courses?.hasCertificate,
        courseCertificateMode: enrollment.courses?.certificateMode,
        sectionId,
        sectionSettingsBySectionId: maps?.sectionSettingsBySectionId || {},
    });
    if (!config.required || config.mode !== 'auto') return;

    const user = await tx.user.findUnique({
        where: { id: enrollment.userId },
        select: { id: true, username: true, profile: { select: { firstName: true, lastName: true } } },
    });
    const result = await issueLegacyAutoCertificate(tx, { ...enrollment, organization_users: { users: user } });
    if (result.issued) {
        await recordCompletionNotification(tx, {
            organizationId: enrollment.organization_id, enrollmentId: enrollment.id, courseId: enrollment.courseId,
            userId: enrollment.userId, type: 'CERTIFICATE_ISSUED', kind: 'certificate_issued',
            title: 'Certificate Issued', message: `Your certificate for "${String(enrollment.courses?.title || 'Course').trim()}" is ready.`,
        });
    }
}

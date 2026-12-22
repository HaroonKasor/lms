import sanitizeHtml from 'sanitize-html';
import { coverUrlFor } from './cover-url';

const COURSE_TYPES = new Set(['MEDIA', 'EXAM', 'CLASSROOM', 'TINCAN']);
const PUBLISHING_STATUS = new Set(['active', 'inactive']);
const VISIBILITY = new Set(['public', 'hidden']);
const APPROVAL = new Set(['auto', 'admin']);
const CERTIFICATE = new Set(['issue', 'none']);

/** Builds a coded validation error suitable for API responses. */
export function authoringError(code, message, field = null) {
    const error = new Error(message);
    error.code = code;
    error.field = field;
    return error;
}

/** Removes dangerous markup while retaining ordinary authored rich text. */
export function sanitizeRichText(value, field = 'description') {
    const source = String(value || '');
    if (source.length > 100_000) {
        throw authoringError('RICH_TEXT_TOO_LONG', 'Rich text must be at most 100,000 characters.', field);
    }
    return sanitizeHtml(source, {
        allowedTags: [
            'p', 'br', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'blockquote',
            'h1', 'h2', 'h3', 'h4', 'a', 'img', 'pre', 'code', 'hr', 'span',
        ],
        allowedAttributes: {
            a: ['href', 'target', 'rel'],
            img: ['src', 'alt', 'width', 'height'],
            span: ['class'],
        },
        allowedSchemes: ['http', 'https', 'mailto'],
        allowedSchemesByTag: { img: ['http', 'https'] },
        transformTags: {
            a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
        },
    }).trim();
}

/**
 * Produces a display-safe text alternative for a course rich-text field.
 * Keep this next to sanitizeRichText so the storage and response contracts
 * cannot quietly acquire different allow-lists.
 */
export function richTextToPlainText(value) {
    return sanitizeHtml(String(value || ''), {
        allowedTags: [],
        allowedAttributes: {},
        disallowedTagsMode: 'discard',
    }).replace(/\s+/g, ' ').trim();
}

/** Validates private course-cover metadata before storage accepts it. */
export function validateCoverImage(value) {
    if (value == null || value === '') return null;
    const path = String(value?.path || value?.name || value).trim();
    const sizeBytes = Number(value?.sizeBytes ?? value?.size ?? 0);
    if (!path || path.length > 500) {
        throw authoringError('INVALID_COVER_IMAGE', 'Cover image path must be at most 500 characters.', 'coverImage');
    }
    if (!/\.(png|jpe?g|webp)$/i.test(path)) {
        throw authoringError('INVALID_COVER_IMAGE', 'Cover image must be PNG, JPG, or WebP.', 'coverImage');
    }
    // Only an uploaded cover or a bundled /images file: never an external URL (4b item 3).
    if (!coverUrlFor(path)) {
        throw authoringError('INVALID_COVER_IMAGE', 'Cover image must be an uploaded cover.', 'coverImage');
    }
    if (Number.isFinite(sizeBytes) && sizeBytes > 4 * 1024 * 1024) {
        throw authoringError('COVER_IMAGE_TOO_LARGE', 'Cover image must be 4 MB or smaller.', 'coverImage');
    }
    return path;
}

/** Validates optional post-test bands and reports score ranges not covered. */
export function validateGradeBands(value) {
    if (value == null) return { bands: [], uncovered: [[0, 100]] };
    if (!Array.isArray(value)) {
        throw authoringError('INVALID_GRADE_BANDS', 'Grade bands must be a list.', 'gradeBands');
    }

    const names = new Set();
    let expectedMin = 0;
    const bands = value.map((item, index) => {
        const name = String(item?.name || '').trim();
        const min = Number(item?.min);
        const max = Number(item?.max);
        if (!name || name.length > 191 || names.has(name.toLowerCase())) {
            throw authoringError('INVALID_GRADE_BANDS', 'Grade-band names must be unique and 1–191 characters.', 'gradeBands');
        }
        if (!Number.isInteger(min) || !Number.isInteger(max) || min !== expectedMin || min > max || max > 100) {
            throw authoringError('INVALID_GRADE_BANDS', 'Grade bands must be consecutive and within 0–100.', 'gradeBands');
        }
        names.add(name.toLowerCase());
        expectedMin = max + 1;
        return { name, min, max, index };
    });

    const uncovered = [];
    let cursor = 0;
    for (const band of bands) {
        if (cursor < band.min) uncovered.push([cursor, band.min - 1]);
        cursor = band.max + 1;
    }
    if (cursor <= 100) uncovered.push([cursor, 100]);
    return { bands: bands.map(({ index, ...band }) => band), uncovered };
}

/** Validates quiz/exam configuration shared by tests and EXAM rounds. */
export function validateExamSettings(value, { postTest = false, required = false, fieldPrefix = '', roundAttempts = false } = {}) {
    const field = (name) => `${fieldPrefix}${name}`;
    if (value == null) {
        if (required) throw authoringError('EXAM_SET_REQUIRED', 'An exam set is required.', field('examSetId'));
        return null;
    }
    const config = { ...value };
    if (!Number.isInteger(Number(config.examSetId)) || Number(config.examSetId) <= 0) {
        throw authoringError('INVALID_EXAM_SET', 'A valid exam set is required.', field('examSetId'));
    }
    const timeLimit = Number(config.timeLimitMin);
    const warningTime = Number(config.warningTimeMin || 0);
    const passMark = Number(config.passMark);
    if (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 1440) {
        throw authoringError('INVALID_TIME_LIMIT', 'Time limit must be from 1 to 1440 minutes.', field('timeLimitMin'));
    }
    if (!Number.isInteger(warningTime) || warningTime < 0 || warningTime > 1440 || warningTime >= timeLimit) {
        throw authoringError('INVALID_WARNING_TIME', 'Warning time must be less than the time limit.', field('warningTimeMin'));
    }
    if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) {
        throw authoringError('INVALID_PASS_MARK', 'Pass mark must be from 0 to 100.', field('passMark'));
    }
    // EXAM rounds may set their own attempt limit (4c item 6); 1 when omitted.
    if (roundAttempts && config.attempts !== undefined && (!Number.isInteger(config.attempts) || config.attempts < 1 || config.attempts > 100)) {
        throw authoringError('INVALID_ATTEMPTS', 'Attempts must be from 1 to 100.', field('attempts'));
    }
    if (postTest && (!Number.isInteger(Number(config.attempts)) || Number(config.attempts) < 1)) {
        throw authoringError('INVALID_ATTEMPTS', 'Post-test attempts must be at least one.', field('attempts'));
    }
    if (config.questionsPerRow !== undefined) {
        const questionsPerRow = Number(config.questionsPerRow);
        if (!Number.isInteger(questionsPerRow) || questionsPerRow < 1 || questionsPerRow > 20) {
            throw authoringError('INVALID_QUESTIONS_PER_ROW', 'Questions per row must be from 1 to 20.', field('questionsPerRow'));
        }
        config.questionsPerRow = questionsPerRow;
    }
    for (const key of ['showAnswers', 'showFeedback', 'shuffleQuestions', 'shuffleAnswers']) {
        if (config[key] !== undefined && typeof config[key] !== 'boolean') {
            throw authoringError('INVALID_EXAM_SETTING', `${key} must be true or false.`, field(key));
        }
    }
    return {
        ...config,
        examSetId: Number(config.examSetId),
        timeLimitMin: timeLimit,
        warningTimeMin: warningTime,
        passMark,
        attempts: postTest ? Number(config.attempts) : (roundAttempts && config.attempts !== undefined ? config.attempts : 1),
        showAnswers: Boolean(config.showAnswers),
        showFeedback: Boolean(config.showFeedback),
        shuffleQuestions: Boolean(config.shuffleQuestions),
        shuffleAnswers: Boolean(config.shuffleAnswers),
    };
}

/** Applies switching rules and clears bindings belonging to the old type. */
export function applyCourseType(payload = {}, existing = null) {
    const nextType = payload.type === undefined ? existing?.authoringType : String(payload.type || '').toUpperCase();
    const oldType = existing?.authoringType || null;
    if (!COURSE_TYPES.has(nextType)) {
        throw authoringError('INVALID_COURSE_TYPE', 'Course type is invalid.', 'type');
    }
    if (nextType === 'TINCAN' && (
        String(process.env.TINCAN_ENABLED || '').toLowerCase() !== 'true'
        || !String(process.env.TINCAN_CONTENT_ORIGIN || '').trim()
    )) {
        throw authoringError('TINCAN_DISABLED', 'TinCan is not enabled for this installation.', 'type');
    }
    if (oldType === 'EXAM' && nextType !== 'EXAM' || oldType !== null && oldType !== 'EXAM' && nextType === 'EXAM') {
        throw authoringError('EXAM_TYPE_LOCKED', 'EXAM courses cannot change type.', 'type');
    }
    const changed = Boolean(oldType && oldType !== nextType);
    const result = {
        authoringType: nextType,
        mediaCourseId: nextType === 'MEDIA' ? payload.mediaCourseId ?? existing?.mediaCourseId ?? null : null,
        examCategoryKey: nextType === 'EXAM' ? payload.examCategoryKey ?? existing?.examCategoryKey ?? null : null,
    };
    if (nextType === 'MEDIA' && !Number.isInteger(Number(result.mediaCourseId))) {
        throw authoringError('MEDIA_COURSE_REQUIRED', 'A media course is required.', 'mediaCourseId');
    }
    if (nextType === 'EXAM' && !String(result.examCategoryKey || '').trim()) {
        throw authoringError('EXAM_CATEGORY_REQUIRED', 'An exam category is required.', 'examCategoryKey');
    }
    if (String(result.examCategoryKey || '').length > 100) {
        throw authoringError('INVALID_EXAM_CATEGORY', 'Exam category must be at most 100 characters.', 'examCategoryKey');
    }
    if (nextType === 'EXAM' && oldType === 'EXAM' && payload.examCategoryKey !== undefined
        && String(payload.examCategoryKey) !== String(existing?.examCategoryKey || '')) {
        throw authoringError('EXAM_CATEGORY_LOCKED', 'The EXAM category is locked once saved.', 'examCategoryKey');
    }
    return { ...result, changed };
}

/** Validates publication choices; draft saves intentionally bypass these choices. */
export function validatePublishing(payload, { draft = false, type = null } = {}) {
    if (draft) {
        // A draft is never live (inactive + hidden), but the other publishing
        // choices the author already made are kept when present and valid
        // (4b item 8); missing ones stay unset until the course is published.
        const out = { authoringStatus: 'inactive', authoringVisibility: 'hidden' };
        const approval = String(payload.approval || '').toLowerCase();
        if (payload.approval !== undefined && payload.approval !== null && payload.approval !== '') {
            if (!APPROVAL.has(approval)) throw authoringError('INVALID_APPROVAL', 'Approval mode is invalid.', 'approval');
            out.authoringApproval = approval;
        }
        if (payload.certificate !== undefined && payload.certificate !== null && payload.certificate !== '') {
            const certificate = type === 'EXAM' ? 'none' : String(payload.certificate).toLowerCase();
            if (!CERTIFICATE.has(certificate)) throw authoringError('INVALID_CERTIFICATE', 'Certificate option is invalid.', 'certificate');
            out.authoringCertificate = certificate;
            if (certificate === 'issue') {
                if (typeof payload.autoApproveCertificate === 'boolean') out.autoApproveCertificate = payload.autoApproveCertificate;
                if (typeof payload.allowPrint === 'boolean') out.allowCertificatePrint = payload.allowPrint;
            } else {
                Object.assign(out, { autoApproveCertificate: null, allowCertificatePrint: null });
            }
        }
        return out;
    }
    const status = String(payload.status || '').toLowerCase();
    const visibility = String(payload.visibility || '').toLowerCase();
    const approval = String(payload.approval || '').toLowerCase();
    let certificate = String(payload.certificate || '').toLowerCase();
    if (!PUBLISHING_STATUS.has(status)) throw authoringError('PUBLISHING_REQUIRED', 'Choose a status.', 'status');
    if (!VISIBILITY.has(visibility)) throw authoringError('PUBLISHING_REQUIRED', 'Choose a visibility.', 'visibility');
    if (!APPROVAL.has(approval)) throw authoringError('PUBLISHING_REQUIRED', 'Choose an approval mode.', 'approval');
    if (type === 'EXAM') certificate = 'none';
    if (!CERTIFICATE.has(certificate)) throw authoringError('PUBLISHING_REQUIRED', 'Choose a certificate option.', 'certificate');
    if (certificate === 'issue' && (typeof payload.autoApproveCertificate !== 'boolean' || typeof payload.allowPrint !== 'boolean')) {
        throw authoringError('CERTIFICATE_SETTINGS_REQUIRED', 'Certificate settings are required.', 'certificate');
    }
    return {
        authoringStatus: status,
        authoringVisibility: visibility,
        authoringApproval: approval,
        authoringCertificate: certificate,
        autoApproveCertificate: certificate === 'issue' ? payload.autoApproveCertificate : null,
        allowCertificatePrint: certificate === 'issue' ? payload.allowPrint : null,
    };
}

/** Tests the public catalogue rule without querying persistence. */
export function isCatalogueVisible(course) {
    return course?.authoringStatus === 'active'
        && course?.authoringVisibility === 'public'
        && course?.categories?.isActive === true
        && Array.isArray(course?.cohorts)
        && course.cohorts.some((round) => effectiveRoundValue(round, course, 'authoringStatus') === 'active'
            && effectiveRoundValue(round, course, 'authoringVisibility') === 'public');
}

/** Uses an explicitly stored round policy, falling back to the course policy. */
export function effectiveRoundValue(round, course, field) {
    return round?.[field] ?? course?.[field] ?? null;
}

/** Reports whether an EXAM round's exam set has become immutable. */
export function isExamSetLocked(attempts = [], result = null) {
    return Boolean(result) || attempts.some((attempt) => ['started', 'finished', 'failed', 'completed']
        .includes(String(attempt?.status || '').toLowerCase()) || attempt?.startedAt || attempt?.submittedAt);
}

// Course wizard form model: API course ⇄ form state ⇄ request payloads,
// client validation that mirrors docs/specs/course-authoring.md, and the
// mapping from API error codes / `field` to the form's fields and steps.
// The server validates again; these checks only let the form point at the
// problem before a round trip.

import { c } from './strings';

export const STEP1_FIELDS = ['type', 'mediaCourseId', 'examCategoryKey', 'courseCode', 'categoryId', 'title', 'titleEn', 'coverImage'];
export const SECTIONS = ['content', 'assessment', 'registration', 'publishing'];
export const PUBLISHING_FIELDS = ['status', 'visibility', 'approval', 'certificate', 'autoApproveCertificate', 'allowPrint'];
export const MAX_RICH_TEXT = 100_000;

const TEST_DEFAULTS = {
    enabled: false,
    examSetId: '',
    attempts: '',
    timeLimitMin: '',
    warningTimeMin: '',
    passMark: '',
    showAnswers: false,
    showFeedback: false,
    shuffleQuestions: false,
    shuffleAnswers: false,
};

export function emptyForm() {
    return {
        type: '',
        mediaCourseId: '',
        examCategoryKey: '',
        courseCode: '',
        categoryId: '',
        title: '',
        titleEn: '',
        coverImagePath: null,
        description: '',
        instructorIds: [],
        prerequisiteCourseIds: [],
        preTest: { ...TEST_DEFAULTS },
        postTest: { ...TEST_DEFAULTS, gradeBands: [] },
        questionnaire: { enabled: false, questionnaireId: '' },
        registration: { anytime: true, from: null, to: null, hours: '', minutes: '', lessonCount: '', unlimitedLearners: true, maxLearners: '' },
        publishing: { status: '', visibility: '', approval: '', certificate: '', autoApproveCertificate: '', allowPrint: '', templateId: '' },
    };
}

/** sanitize-html escapes & < > in text; the description is Markdown, so undo that for the editor. */
export function decodeEntities(text) {
    return String(text || '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&');
}

const str = (value) => (value === null || value === undefined ? '' : String(value));
const boolStr = (value) => (typeof value === 'boolean' ? String(value) : '');
const isoDay = (value) => (value ? String(value).slice(0, 10) : null);

function testFromConfig(config, { post = false } = {}) {
    if (!config || typeof config !== 'object') return post ? { ...TEST_DEFAULTS, gradeBands: [] } : { ...TEST_DEFAULTS };
    const base = {
        enabled: true,
        examSetId: str(config.examSetId),
        attempts: post ? str(config.attempts) : '',
        timeLimitMin: str(config.timeLimitMin),
        warningTimeMin: str(config.warningTimeMin),
        passMark: str(config.passMark),
        showAnswers: Boolean(config.showAnswers),
        showFeedback: Boolean(config.showFeedback),
        shuffleQuestions: Boolean(config.shuffleQuestions),
        shuffleAnswers: Boolean(config.shuffleAnswers),
    };
    if (post) {
        base.gradeBands = Array.isArray(config.gradeBands)
            ? config.gradeBands.map((band) => ({ name: str(band.name), max: str(band.max) }))
            : [];
    }
    return base;
}

/** Stored course (GET /api/admin/courses/[id]) → form state. */
export function formFromCourse(course) {
    const form = emptyForm();
    if (!course) return form;
    const reg = course.registrationConfig && typeof course.registrationConfig === 'object' ? course.registrationConfig : {};
    const minutes = Number.isInteger(Number(reg.durationMinutes)) && reg.durationMinutes !== null && reg.durationMinutes !== '' ? Number(reg.durationMinutes) : null;
    const isDraft = !course.authoringApproval || !course.authoringCertificate;
    return {
        ...form,
        type: course.authoringType || '',
        mediaCourseId: str(course.mediaCourseId),
        examCategoryKey: str(course.examCategoryKey),
        courseCode: str(course.courseCode),
        categoryId: str(course.categoryId),
        title: str(course.title),
        titleEn: str(course.titleEn),
        coverImagePath: course.coverImagePath || null,
        description: decodeEntities(course.description),
        instructorIds: (course.instructorIds || []).map(String),
        prerequisiteCourseIds: (course.prerequisiteCourseIds || []).map(String),
        preTest: testFromConfig(course.preTestConfig),
        postTest: testFromConfig(course.postTestConfig, { post: true }),
        questionnaire: { enabled: Boolean(course.questionnaireId), questionnaireId: str(course.questionnaireId) },
        registration: {
            anytime: !(reg.registrationStart || reg.registrationEnd) && reg.anytime !== false,
            from: isoDay(reg.registrationStart),
            to: isoDay(reg.registrationEnd),
            hours: minutes === null ? '' : String(Math.floor(minutes / 60)),
            minutes: minutes === null ? '' : String(minutes % 60),
            lessonCount: str(reg.lessonCount),
            unlimitedLearners: reg.maxLearners === undefined || reg.maxLearners === null || reg.maxLearners === '' || reg.unlimitedLearners === true,
            maxLearners: str(reg.maxLearners),
        },
        // A draft has no stored choices yet: the admin must pick (spec: "NO defaults").
        publishing: {
            status: isDraft ? '' : str(course.authoringStatus),
            visibility: isDraft ? '' : str(course.authoringVisibility),
            approval: str(course.authoringApproval),
            certificate: course.authoringType === 'EXAM' ? 'none' : str(course.authoringCertificate),
            autoApproveCertificate: boolStr(course.autoApproveCertificate),
            allowPrint: boolStr(course.allowCertificatePrint),
            templateId: str(course.certificateTemplateId),
        },
    };
}

const toInt = (value) => {
    const text = String(value ?? '').trim();
    if (!/^-?\d+$/.test(text)) return null;
    return Number.parseInt(text, 10);
};
const toNumber = (value) => {
    const text = String(value ?? '').trim();
    if (text === '' || !/^-?\d+(\.\d+)?$/.test(text)) return null;
    return Number(text);
};

/** Step 1 fields as the API names them. */
export function basicsPayload(form) {
    const payload = {
        type: form.type,
        courseCode: form.courseCode.trim(),
        title: form.title.trim(),
        titleEn: form.titleEn.trim(),
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        coverImagePath: form.coverImagePath || null,
    };
    if (form.type === 'MEDIA') payload.mediaCourseId = form.mediaCourseId ? Number(form.mediaCourseId) : null;
    if (form.type === 'EXAM') payload.examCategoryKey = form.examCategoryKey || null;
    return payload;
}

function testPayload(test, { post = false } = {}) {
    if (!test.enabled) return null;
    const payload = {
        examSetId: toInt(test.examSetId),
        timeLimitMin: toInt(test.timeLimitMin),
        warningTimeMin: toInt(test.warningTimeMin) ?? 0,
        passMark: toNumber(test.passMark),
        showAnswers: Boolean(test.showAnswers),
        showFeedback: Boolean(test.showFeedback),
        shuffleQuestions: Boolean(test.shuffleQuestions),
        shuffleAnswers: Boolean(test.shuffleAnswers),
    };
    if (post) {
        payload.attempts = toInt(test.attempts);
        payload.gradeBands = bandsWithMin(test.gradeBands).map(({ name, min, max }) => ({ name: name.trim(), min, max: toInt(max) }));
    }
    return payload;
}

/** Each band starts at the previous max + 1 (the first at 0); min is never typed. */
export function bandsWithMin(bands = []) {
    let min = 0;
    return bands.map((band) => {
        const row = { ...band, min };
        const max = toInt(band.max);
        min = max === null ? min : max + 1;
        return row;
    });
}

/** Score ranges no band covers, e.g. [[90, 100]] (the API returns the same as `uncovered`). */
export function uncoveredRanges(bands = []) {
    const rows = bandsWithMin(bands);
    let cursor = 0;
    for (const row of rows) {
        const max = toInt(row.max);
        if (max === null) return [];
        cursor = max + 1;
    }
    return rows.length > 0 && cursor <= 100 ? [[cursor, 100]] : [];
}

function registrationPayload(reg) {
    const hours = toInt(reg.hours);
    const minutes = toInt(reg.minutes);
    const hasDuration = hours !== null || minutes !== null;
    return {
        anytime: Boolean(reg.anytime),
        registrationStart: reg.anytime ? null : reg.from || null,
        registrationEnd: reg.anytime ? null : reg.to || null,
        durationMinutes: hasDuration ? (hours || 0) * 60 + (minutes || 0) : null,
        lessonCount: toInt(reg.lessonCount),
        unlimitedLearners: Boolean(reg.unlimitedLearners),
        maxLearners: reg.unlimitedLearners ? null : toInt(reg.maxLearners),
    };
}

/**
 * Everything the PATCH accepts. `draft` = "บันทึกร่าง": publishing choices are
 * not sent (the API stores a draft as inactive + hidden and ignores them),
 * and incomplete optional parts are left unchanged instead of failing.
 */
export function coursePayload(form, { draft = false } = {}) {
    const payload = {
        ...basicsPayload(form),
        description: form.description,
        instructorIds: form.instructorIds.map(Number),
        prerequisiteCourseIds: form.prerequisiteCourseIds.map(Number),
        registration: registrationPayload(form.registration),
    };
    const errors = draft ? validateDetails(form, { draft: true }) : {};
    const preBroken = Object.keys(errors).some((key) => key.startsWith('preTest.'));
    const postBroken = Object.keys(errors).some((key) => key.startsWith('postTest.'));
    if (!preBroken) payload.preTest = testPayload(form.preTest);
    if (!postBroken) payload.postTest = testPayload(form.postTest, { post: true });
    if (draft) {
        if (Object.keys(errors).some((key) => key.startsWith('registration.'))) delete payload.registration;
        return { ...payload, saveDraft: true };
    }
    const pub = form.publishing;
    const certificate = form.type === 'EXAM' ? 'none' : pub.certificate;
    Object.assign(payload, {
        status: pub.status,
        visibility: pub.visibility,
        approval: pub.approval,
        certificate,
    });
    if (certificate === 'issue') {
        payload.autoApproveCertificate = pub.autoApproveCertificate === 'true';
        payload.allowPrint = pub.allowPrint === 'true';
    }
    return payload;
}

/** Step 1 checks (create needs these before anything can be saved, draft included). */
export function validateBasics(form) {
    const errors = {};
    const e = c.err;
    if (!form.type) errors.type = e.type;
    if (form.type === 'TINCAN') errors.type = e.tincanDisabled;
    if (form.type === 'MEDIA' && !form.mediaCourseId) errors.mediaCourseId = e.mediaCourseId;
    if (form.type === 'EXAM' && !form.examCategoryKey) errors.examCategoryKey = e.examCategoryKey;
    const code = form.courseCode.trim();
    if (!code) errors.courseCode = e.courseCode;
    else if (code.length > 100) errors.courseCode = e.courseCodeLong;
    if (!form.categoryId) errors.categoryId = e.categoryId;
    const title = form.title.trim();
    if (!title) errors.title = e.title;
    else if (title.length > 255) errors.title = e.titleLong;
    const titleEn = form.titleEn.trim();
    if (!titleEn) errors.titleEn = e.titleEn;
    else if (titleEn.length > 255) errors.titleEn = e.titleLong;
    return errors;
}

function validateTest(test, prefix, errors, { post = false } = {}) {
    if (!test.enabled) return;
    const e = c.err;
    const set = toInt(test.examSetId);
    if (!set || set <= 0) errors[`${prefix}.examSetId`] = e.examSetId;
    if (post) {
        const attempts = toInt(test.attempts);
        if (attempts === null || attempts < 1) errors[`${prefix}.attempts`] = e.attempts;
    }
    const limit = toInt(test.timeLimitMin);
    if (limit === null || limit < 1 || limit > 1440) errors[`${prefix}.timeLimitMin`] = e.timeLimitMin;
    const warnText = String(test.warningTimeMin ?? '').trim();
    const warn = warnText === '' ? 0 : toInt(warnText);
    if (warn === null || warn < 0 || warn > 1440 || (limit !== null && warn >= limit)) errors[`${prefix}.warningTimeMin`] = e.warningTimeMin;
    const pass = toNumber(test.passMark);
    if (pass === null || pass < 0 || pass > 100) errors[`${prefix}.passMark`] = e.passMark;
    if (post && Array.isArray(test.gradeBands) && test.gradeBands.length > 0) {
        const names = new Set();
        let expected = 0;
        let ok = true;
        for (const band of test.gradeBands) {
            const name = String(band.name || '').trim();
            const max = toInt(band.max);
            if (!name || name.length > 191 || names.has(name.toLowerCase())) ok = false;
            if (max === null || max < expected || max > 100) ok = false;
            names.add(name.toLowerCase());
            expected = max === null ? expected : max + 1;
        }
        if (!ok) errors[`${prefix}.gradeBands`] = e.gradeBands;
    }
}

/** Step 2 checks. `draft` skips what a draft may leave empty (description, instructors, publishing). */
export function validateDetails(form, { draft = false } = {}) {
    const errors = {};
    const e = c.err;
    const descriptionText = String(form.description || '').trim();
    if (!draft && !descriptionText) errors.description = e.description;
    if (form.description.length > MAX_RICH_TEXT) errors.description = e.descriptionLong;
    if (!draft && form.instructorIds.length === 0) errors.instructorIds = e.instructorIds;
    validateTest(form.preTest, 'preTest', errors);
    validateTest(form.postTest, 'postTest', errors, { post: true });
    if (form.questionnaire.enabled && !form.questionnaire.questionnaireId) errors['questionnaire.questionnaireId'] = e.questionnaire;

    const reg = form.registration;
    if (!reg.anytime && reg.from && reg.to && reg.to < reg.from) errors['registration.range'] = e.dateRange;
    for (const key of ['hours', 'minutes', 'lessonCount']) {
        const text = String(reg[key] ?? '').trim();
        if (text !== '' && (toInt(text) === null || toInt(text) < 0)) errors[`registration.${key}`] = e.wholeNumber;
    }
    if (!reg.unlimitedLearners) {
        const max = toInt(reg.maxLearners);
        if (max === null || max < 1) errors['registration.maxLearners'] = e.maxLearners;
    }

    if (!draft) {
        const pub = form.publishing;
        if (!pub.status) errors.status = e.status;
        if (!pub.visibility) errors.visibility = e.visibility;
        if (!pub.approval) errors.approval = e.approval;
        const certificate = form.type === 'EXAM' ? 'none' : pub.certificate;
        if (!certificate) errors.certificate = e.certificate;
        if (certificate === 'issue') {
            if (!pub.autoApproveCertificate) errors.autoApproveCertificate = e.autoApproveCertificate;
            if (!pub.allowPrint) errors.allowPrint = e.allowPrint;
        }
    }
    return errors;
}

/** Which step / section a form error key belongs to. */
export function locate(key) {
    if (STEP1_FIELDS.includes(key)) return { step: 1, section: null };
    if (['description', 'instructorIds', 'prerequisiteCourseIds'].includes(key)) return { step: 2, section: 'content' };
    if (key.startsWith('preTest.') || key.startsWith('postTest.') || key.startsWith('questionnaire.')) return { step: 2, section: 'assessment' };
    if (key.startsWith('registration')) return { step: 2, section: 'registration' };
    return { step: 2, section: 'publishing' };
}

/** Toast text for a set of errors (Figma L-B2.4 / L-B2.5 wording). */
export function errorsToast(errors) {
    const keys = Object.keys(errors);
    if (keys.length === 0) return null;
    const step1 = keys.filter((key) => locate(key).step === 1);
    if (step1.length > 0) return c.toastFixStep1(step1.length);
    const sections = keys.map((key) => locate(key).section);
    const first = sections[0];
    const inFirst = sections.filter((section) => section === first).length;
    if (first === 'publishing' && keys.every((key) => PUBLISHING_FIELDS.includes(key))) return c.toastChoosePublishing(inFirst);
    return c.toastFixSection(inFirst, c.sections[first]);
}

// API error code → Thai message for the field (the API writes English).
const CODE_MESSAGES = {
    INVALID_COURSE_CODE: c.err.courseCode,
    COURSE_CODE_EXISTS: c.err.courseCodeTaken,
    INVALID_TITLE: c.err.title,
    INVALID_TITLE_EN: c.err.titleEn,
    CATEGORY_REQUIRED: c.err.categoryId,
    CATEGORY_NOT_FOUND: c.err.categoryId,
    INVALID_COURSE_TYPE: c.err.type,
    TINCAN_DISABLED: c.err.tincanDisabled,
    EXAM_TYPE_LOCKED: c.err.examTypeLocked,
    MEDIA_COURSE_REQUIRED: c.err.mediaCourseId,
    MEDIA_COURSE_NOT_FOUND: c.err.mediaMissing,
    MEDIA_COURSE_FORBIDDEN: c.err.mediaForbidden,
    EXAM_CATEGORY_REQUIRED: c.err.examCategoryKey,
    EXAM_CATEGORY_LOCKED: c.err.examCategoryLocked,
    INVALID_EXAM_CATEGORY: c.err.examCategoryKey,
    INVALID_COVER_IMAGE: c.err.coverType,
    COVER_IMAGE_TOO_LARGE: c.err.coverSize,
    COVER_IMAGE_REQUIRED: c.err.coverType,
    DESCRIPTION_REQUIRED: c.err.description,
    RICH_TEXT_TOO_LONG: c.err.descriptionLong,
    INSTRUCTOR_REQUIRED: c.err.instructorIds,
    INVALID_INSTRUCTORS: c.err.instructorInvalid,
    INVALID_INSTRUCTOR: c.err.instructorInvalid,
    TOO_MANY_INSTRUCTORS: c.err.instructorInvalid,
    INVALID_PREREQUISITE: c.err.prerequisite,
    SELF_PREREQUISITE: c.err.prerequisite,
    TOO_MANY_PREREQUISITES: c.err.prerequisite,
    INVALID_EXAM_SET: c.err.examSetId,
    INVALID_TIME_LIMIT: c.err.timeLimitMin,
    INVALID_WARNING_TIME: c.err.warningTimeMin,
    INVALID_PASS_MARK: c.err.passMark,
    INVALID_ATTEMPTS: c.err.attempts,
    INVALID_GRADE_BANDS: c.err.gradeBands,
    SURVEY_REQUIRED: c.err.questionnaire,
    INVALID_REGISTRATION: c.err.wholeNumber,
    INVALID_DATE: c.err.dateRange,
    INVALID_DATE_RANGE: c.err.dateRange,
    CERTIFICATE_SETTINGS_REQUIRED: c.err.autoApproveCertificate,
    COURSE_NOT_DRAFT: c.draftActiveReason,
};

const EXAM_SETTING_FIELDS = ['examSetId', 'timeLimitMin', 'warningTimeMin', 'passMark', 'attempts'];

/**
 * API error → { key, message } for the form, or null when it is not about a
 * field (the caller then toasts). Pre- and post-test errors come back with a
 * bare field ("passMark"), so they go to whichever enabled test the client
 * check also flags, else the post-test when it is the only one on.
 */
export function fieldErrorFromApi(error, form) {
    if (!error?.code) return null;
    const field = String(error.field || '');
    if (error.code === 'PUBLISHING_REQUIRED' && PUBLISHING_FIELDS.includes(field)) return { key: field, message: c.err[field] };
    const message = CODE_MESSAGES[error.code];
    if (!message) return null;
    if (error.code === 'CERTIFICATE_SETTINGS_REQUIRED') return { key: 'autoApproveCertificate', message };
    if (field === 'coverImage') return { key: 'coverImage', message };
    if (field.startsWith('registration')) {
        const sub = field.split('.')[1];
        if (sub === 'registrationStart' || sub === 'registrationEnd') return { key: 'registration.range', message: c.err.dateRange };
        if (sub === 'durationMinutes') return { key: 'registration.hours', message };
        if (sub === 'maxLearners') return { key: 'registration.maxLearners', message: c.err.maxLearners };
        if (sub === 'lessonCount') return { key: 'registration.lessonCount', message };
        return { key: 'registration.range', message };
    }
    // Newer API answers name the test: "preTest.passMark", "postTest.gradeBands".
    const prefixed = /^(preTest|postTest)\.(.+)$/.exec(field);
    if (prefixed && (EXAM_SETTING_FIELDS.includes(prefixed[2]) || prefixed[2] === 'gradeBands')) return { key: field, message };
    if (field === 'gradeBands') return { key: 'postTest.gradeBands', message };
    if (field.startsWith('questionnaire')) return { key: 'questionnaire.questionnaireId', message };
    if (EXAM_SETTING_FIELDS.includes(field)) {
        const pre = form?.preTest?.enabled;
        const post = form?.postTest?.enabled;
        const prefix = pre && !post ? 'preTest' : 'postTest';
        return { key: `${prefix}.${field}`, message };
    }
    if (STEP1_FIELDS.includes(field) || ['description', 'instructorIds', 'prerequisiteCourseIds'].includes(field)) return { key: field, message };
    return null;
}

/** Counts the enabled assessment parts (for the publish checklist). */
export function assessmentCount(form) {
    return [form.preTest.enabled, form.postTest.enabled, form.questionnaire.enabled].filter(Boolean).length;
}

// Pure helpers for rounds: how a round reads in the list, the form state
// ⇄ API payload, client checks that mirror prepareRoundData /
// validatePublishing / validateExamSettings, and learner status display.

import { THAI_MONTHS_SHORT, toBuddhistYear, toIsoDate } from '@/components/ui/format';
import { r } from './strings';

const pad = (n) => String(n).padStart(2, '0');

/** A round's stored policy wins; a missing value falls back to the course. */
export const effective = (round, course, field) => round?.[field] ?? course?.[field] ?? null;

export function roundStatus(round, course) {
    return effective(round, course, 'authoringStatus') === 'active' ? 'active' : 'inactive';
}
export function roundVisibility(round, course) {
    return effective(round, course, 'authoringVisibility') === 'public' ? 'public' : 'hidden';
}

/** Date → "1 พ.ย. 69" (two-digit พ.ศ., as in the Figma list). */
export function shortThaiDate(value) {
    const date = value instanceof Date ? value : value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return `${date.getDate()} ${THAI_MONTHS_SHORT[date.getMonth()]} ${String(toBuddhistYear(date.getFullYear())).slice(-2)}`;
}

/** "1 พ.ย. 69 – 31 ม.ค. 70", "ตั้งแต่ …", "ถึง …" or null when unlimited. */
export function rangeText(start, end) {
    const a = shortThaiDate(start);
    const b = shortThaiDate(end);
    if (a && b) return `${a} – ${b}`;
    if (a) return `ตั้งแต่ ${a}`;
    if (b) return `ถึง ${b}`;
    return null;
}

/** "การรับสมัคร": anytime · open window text · closed (window over). */
export function registrationText(round, now = new Date()) {
    if (!round.registration_start && !round.registration_end) return { kind: 'anytime', text: r.regAnytime };
    if (round.registration_end && new Date(round.registration_end) < now) return { kind: 'closed', text: r.regClosed };
    return { kind: 'window', text: rangeText(round.registration_start, round.registration_end) };
}

// ── Form ────────────────────────────────────────────────────────────

const localDate = (value) => (value ? toIsoDate(new Date(value)) : null);
const localTime = (value) => {
    if (!value) return '';
    const d = new Date(value);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function emptyRoundForm(course) {
    const isExam = course?.authoringType === 'EXAM';
    return {
        code: '',
        name: '',
        detail: '',
        regAnytime: true,
        regFrom: null,
        regTo: null,
        learnAnytime: true,
        learnFrom: null,
        learnTo: null,
        learnFromTime: '09:00',
        learnToTime: '17:00',
        unlimited: true,
        maxLearners: '',
        // Spec: a missing round value falls back to the course; start from the course's choices.
        status: course?.authoringStatus || '',
        visibility: course?.authoringVisibility || '',
        approval: course?.authoringApproval || '',
        certificate: isExam ? 'none' : course?.authoringCertificate || '',
        autoApproveCertificate: typeof course?.autoApproveCertificate === 'boolean' ? String(course.autoApproveCertificate) : '',
        allowPrint: typeof course?.allowCertificatePrint === 'boolean' ? String(course.allowCertificatePrint) : '',
        groupIds: [],
        exam: { examSetId: '', timeLimitMin: '', warningTimeMin: '', questionsPerRow: '', passMark: '', attempts: '', showAnswers: false, showFeedback: false, shuffleQuestions: false, shuffleAnswers: false },
    };
}

const str = (v) => (v === null || v === undefined ? '' : String(v));

export function formFromRound(round, course) {
    const form = emptyRoundForm(course);
    const exam = round.examConfig && typeof round.examConfig === 'object' ? round.examConfig : null;
    return {
        ...form,
        code: str(round.code),
        name: str(round.name),
        detail: decode(round.detail),
        regAnytime: !round.registration_start && !round.registration_end,
        regFrom: localDate(round.registration_start),
        regTo: localDate(round.registration_end),
        learnAnytime: !round.start_at && !round.end_at,
        learnFrom: localDate(round.start_at),
        learnTo: localDate(round.end_at),
        learnFromTime: round.start_at ? localTime(round.start_at) : form.learnFromTime,
        learnToTime: round.end_at ? localTime(round.end_at) : form.learnToTime,
        unlimited: round.max_learners == null,
        maxLearners: str(round.max_learners),
        status: str(effective(round, course, 'authoringStatus')),
        visibility: str(effective(round, course, 'authoringVisibility')),
        approval: str(effective(round, course, 'authoringApproval')),
        certificate: course?.authoringType === 'EXAM' ? 'none' : str(effective(round, course, 'authoringCertificate')),
        autoApproveCertificate: str(round.autoApproveCertificate ?? course?.autoApproveCertificate ?? ''),
        allowPrint: str(round.allowCertificatePrint ?? course?.allowCertificatePrint ?? ''),
        groupIds: (Array.isArray(round.groupIds) ? round.groupIds : []).map(String),
        exam: exam
            ? {
                  examSetId: str(exam.examSetId),
                  timeLimitMin: str(exam.timeLimitMin),
                  warningTimeMin: str(exam.warningTimeMin),
                  questionsPerRow: str(exam.questionsPerRow),
                  passMark: str(exam.passMark),
                  attempts: str(exam.attempts),
                  showAnswers: Boolean(exam.showAnswers),
                  showFeedback: Boolean(exam.showFeedback),
                  shuffleQuestions: Boolean(exam.shuffleQuestions),
                  shuffleAnswers: Boolean(exam.shuffleAnswers),
              }
            : form.exam,
    };
}

/** sanitize-html escapes & < > in text; the detail is Markdown, so undo that for the editor. */
export function decode(text) {
    return String(text || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
const int = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : null);
const num = (v) => (/^\d+(\.\d+)?$/.test(String(v ?? '').trim()) ? Number(v) : null);

/** Local "YYYY-MM-DD" (+ "HH:MM") → ISO instant. A date-only end means the end of that day. */
export function toInstant(day, time = null, { endOfDay = false } = {}) {
    if (!day) return null;
    const [y, m, d] = day.split('-').map(Number);
    if (time) {
        const [hh, mm] = time.split(':').map(Number);
        return new Date(y, m - 1, d, hh, mm, 0).toISOString();
    }
    return endOfDay ? new Date(y, m - 1, d, 23, 59, 59).toISOString() : new Date(y, m - 1, d).toISOString();
}

export function validateRound(form, { isExam = false } = {}) {
    const e = r.err;
    const errors = {};
    const code = form.code.trim();
    const name = form.name.trim();
    if (!code || code.length > 100) errors.code = e.code;
    if (!name || name.length > 255) errors.name = e.name;
    if (!form.detail.trim()) errors.detail = e.detail;
    else if (form.detail.length > 100_000) errors.detail = e.detailLong;
    if (!form.regAnytime) {
        if (!form.regFrom && !form.regTo) errors.regRange = e.dateMissing;
        else if (form.regFrom && form.regTo && form.regTo < form.regFrom) errors.regRange = e.dateOrder;
    }
    if (!form.learnAnytime) {
        if (!form.learnFrom && !form.learnTo) errors.learnRange = e.dateMissing;
        if (form.learnFrom && !isTime(form.learnFromTime)) errors.learnFromTime = e.time;
        if (form.learnTo && !isTime(form.learnToTime)) errors.learnToTime = e.time;
        if (form.learnFrom && form.learnTo && !errors.learnFromTime && !errors.learnToTime
            && `${form.learnTo}T${form.learnToTime}` < `${form.learnFrom}T${form.learnFromTime}`) errors.learnRange = e.dateOrder;
    }
    if (!form.unlimited) {
        const max = int(form.maxLearners);
        if (max === null || max < 1) errors.maxLearners = e.maxLearners;
    }
    if (!form.status) errors.status = e.status;
    if (!form.visibility) errors.visibility = e.visibility;
    if (!form.approval) errors.approval = e.approval;
    const certificate = isExam ? 'none' : form.certificate;
    if (!certificate) errors.certificate = e.certificate;
    if (certificate === 'issue') {
        if (!form.autoApproveCertificate) errors.autoApproveCertificate = e.autoApproveCertificate;
        if (!form.allowPrint) errors.allowPrint = e.allowPrint;
    }
    if (isExam) {
        const x = form.exam;
        if (!int(x.examSetId)) errors['exam.examSetId'] = e.examSet;
        const limit = int(x.timeLimitMin);
        if (limit === null || limit < 1 || limit > 1440) errors['exam.timeLimitMin'] = e.timeLimit;
        const warnText = String(x.warningTimeMin ?? '').trim();
        const warn = warnText === '' ? 0 : int(warnText);
        if (warn === null || warn > 1440 || (limit !== null && warn >= limit)) errors['exam.warningTimeMin'] = e.warningTime;
        if (String(x.questionsPerRow ?? '').trim() !== '') {
            const per = int(x.questionsPerRow);
            if (per === null || per < 1 || per > 20) errors['exam.questionsPerRow'] = e.questionsPerRow;
        }
        const pass = num(x.passMark);
        if (pass === null || pass > 100) errors['exam.passMark'] = e.passMark;
    }
    return errors;
}

export function roundPayload(form, { isExam = false } = {}) {
    const certificate = isExam ? 'none' : form.certificate;
    const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        detail: form.detail,
        registrationStart: form.regAnytime ? null : toInstant(form.regFrom),
        registrationEnd: form.regAnytime ? null : toInstant(form.regTo, null, { endOfDay: true }),
        learningStart: form.learnAnytime ? null : toInstant(form.learnFrom, form.learnFromTime),
        learningEnd: form.learnAnytime ? null : toInstant(form.learnTo, form.learnToTime),
        maxLearners: form.unlimited ? null : Number(form.maxLearners),
        status: form.status,
        visibility: form.visibility,
        approval: form.approval,
        certificate,
        groupIds: form.groupIds.map(Number),
    };
    if (certificate === 'issue') {
        payload.autoApproveCertificate = form.autoApproveCertificate === 'true';
        payload.allowPrint = form.allowPrint === 'true';
    }
    if (isExam) {
        const x = form.exam;
        payload.exam = {
            examSetId: Number(x.examSetId),
            timeLimitMin: Number(x.timeLimitMin),
            warningTimeMin: String(x.warningTimeMin ?? '').trim() === '' ? 0 : Number(x.warningTimeMin),
            passMark: Number(x.passMark),
            showAnswers: Boolean(x.showAnswers),
            showFeedback: Boolean(x.showFeedback),
            shuffleQuestions: Boolean(x.shuffleQuestions),
            shuffleAnswers: Boolean(x.shuffleAnswers),
        };
        if (String(x.questionsPerRow ?? '').trim() !== '') payload.exam.questionsPerRow = Number(x.questionsPerRow);
    }
    return payload;
}

const CODE_FIELDS = {
    INVALID_ROUND_CODE: ['code', r.err.code],
    ROUND_CODE_EXISTS: ['code', r.err.codeTaken],
    INVALID_ROUND_NAME: ['name', r.err.name],
    DETAIL_REQUIRED: ['detail', r.err.detail],
    RICH_TEXT_TOO_LONG: ['detail', r.err.detailLong],
    INVALID_MAX_LEARNERS: ['maxLearners', r.err.maxLearners],
    INVALID_GROUP_IDS: ['groupIds', r.err.groups],
    TOO_MANY_GROUP_IDS: ['groupIds', r.err.groups],
    EXAM_SET_REQUIRED: ['exam.examSetId', r.err.examSet],
    INVALID_EXAM_SET: ['exam.examSetId', r.err.examSet],
    EXAM_SET_LOCKED: ['exam.examSetId', r.err.examSetLocked],
    INVALID_TIME_LIMIT: ['exam.timeLimitMin', r.err.timeLimit],
    INVALID_WARNING_TIME: ['exam.warningTimeMin', r.err.warningTime],
    INVALID_QUESTIONS_PER_ROW: ['exam.questionsPerRow', r.err.questionsPerRow],
    INVALID_PASS_MARK: ['exam.passMark', r.err.passMark],
    CERTIFICATE_SETTINGS_REQUIRED: ['autoApproveCertificate', r.err.autoApproveCertificate],
};

/** API error → { key, message } on the form, or null (the caller toasts). */
export function roundFieldError(error) {
    if (!error?.code) return null;
    const field = String(error.field || '');
    if (error.code === 'PUBLISHING_REQUIRED' && r.err[field]) return { key: field, message: r.err[field] };
    if (error.code === 'INVALID_DATE_RANGE' || error.code === 'INVALID_DATE') {
        return { key: field.startsWith('registration') ? 'regRange' : 'learnRange', message: r.err.dateOrder };
    }
    const hit = CODE_FIELDS[error.code];
    return hit ? { key: hit[0], message: hit[1] } : null;
}

// ── Learners ────────────────────────────────────────────────────────

export const LEARNER_STATUS_META = {
    pending: { tone: 'warning' },
    rejected: { tone: 'danger' },
    not_started: { tone: 'neutral' },
    learning: { tone: 'info' },
    completed: { tone: 'success' },
    failed: { tone: 'danger' },
    suspended: { tone: 'warning' },
    cancelled: { tone: 'neutral' },
};

/**
 * The learners API maps pending and rejected enrolments to "not_started";
 * an admin also gets the course's legacy statuses, which still tell them apart.
 */
export function mergeLearnerStatus(learners, legacyById) {
    return learners.map((row) => {
        const legacy = legacyById?.get(String(row.enrollmentId));
        if (legacy === 'PENDING') return { ...row, status: 'pending' };
        if (legacy === 'REJECTED') return { ...row, status: 'rejected' };
        if (legacy === 'CANCELLED') return { ...row, status: 'cancelled' };
        return row;
    });
}

/** Which bulk action applies to a learner (mirrors enrollmentTransition + the cancel route). */
export const ACTION_APPLIES = {
    approve: (row) => row.status === 'pending',
    reject: (row) => row.status === 'pending',
    suspend: (row) => !['suspended', 'rejected', 'cancelled'].includes(row.status),
    restore: (row) => row.status === 'suspended',
    remove: (row) => ['pending', 'not_started', 'learning'].includes(row.status),
};
export const ACTION_STATUS = { approve: 'enrolled', reject: 'rejected', suspend: 'suspended', restore: 'enrolled' };

/** "5 นาทีก่อน", "เมื่อวาน", "3 วันก่อน", then a short date. */
export function relativeThai(value, now = new Date()) {
    if (!value) return r.never;
    const then = new Date(value);
    const diff = Math.max(0, now.getTime() - then.getTime());
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'เมื่อสักครู่';
    if (min < 60) return `${min} นาทีก่อน`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `${hours} ชั่วโมงก่อน`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'เมื่อวาน';
    if (days < 7) return `${days} วันก่อน`;
    return shortThaiDate(then);
}

/** QR expiry: absolute Thai date-time and what is left. */
export function qrExpiry(seconds, now = new Date()) {
    const at = new Date(now.getTime() + Number(seconds || 0) * 1000);
    const left = Math.max(0, at.getTime() - now.getTime());
    const days = Math.floor(left / 86_400_000);
    const hours = Math.ceil(left / 3_600_000);
    const when = `${at.getDate()} ${THAI_MONTHS_SHORT[at.getMonth()]} ${toBuddhistYear(at.getFullYear())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
    return { when, days, hours };
}

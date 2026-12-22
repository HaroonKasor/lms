// Pure helpers for the learner's course rows. No server imports, so both the
// server loaders and the client views (and Jest) can use them.
import { daysUntil, timeOf } from './dates';

export const TABS = ['learning', 'completed', 'pending', 'cancelled'];
export const DEFAULT_TAB = 'learning';
export const SORTS = ['recent', 'enrolled', 'ending', 'title'];
export const DEFAULT_SORT = 'recent';
export const PAGE_SIZE = 10;
/** A round end this close (days) is drawn in red with "เหลือ N วัน". */
export const URGENT_DAYS = 7;

const first = (value) => (Array.isArray(value) ? value[0] : value);

/** `?tab=` → a known tab, anything else → the default (never echoed back raw). */
export function parseTab(raw) {
    const value = String(first(raw) ?? '').trim().toLowerCase();
    return TABS.includes(value) ? value : DEFAULT_TAB;
}

/** `?sort=` → a known sort, anything else → the default. */
export function parseSort(raw) {
    const value = String(first(raw) ?? '').trim().toLowerCase();
    return SORTS.includes(value) ? value : DEFAULT_SORT;
}

// GET /api/enrollments sends the legacy upper-case status
// (docs/specs/phase2-learner.md). SUSPENDED is an admin hold: the server
// refuses play, re-enrolment and learner cancel (409) for it, so it is not
// "กำลังเรียน" (no เรียนต่อ, no progress to chase) and not "รออนุมัติ"
// (nothing to withdraw). It joins the inactive tab with its own
// "ถูกระงับ" pill and only "ดูคอร์ส".
const TAB_BY_STATUS = {
    APPROVED: 'learning',
    LEARNING: 'learning',
    IN_PROGRESS: 'learning',
    SUSPENDED: 'cancelled',
    COMPLETED: 'completed',
    PENDING: 'pending',
    CANCELLED: 'cancelled',
    FAILED: 'cancelled',
    REJECTED: 'cancelled',
};

export function tabOf(status) {
    return TAB_BY_STATUS[String(status || '').toUpperCase()] || 'learning';
}

/** Where "เรียนต่อ" goes: the media player for media courses, else the section player. */
export function continueHref(row) {
    const id = Number(row?.courseId);
    return row?.isMedia ? `/courses/${id}/play` : `/courses/${id}/learn`;
}

export const courseHref = (row) => `/courses/${Number(row.courseId)}`;
export const resultsHref = (row) => `/courses/${Number(row.courseId)}/report`;
/** The learner's own certificate: the holder view (view, download, then verify from there). */
export const certificateHref = (row) => (row.certificate?.code ? `/certificates/${encodeURIComponent(row.certificate.code)}` : null);

function clampPercent(value) {
    const n = Math.round(Number(value) || 0);
    return Math.max(0, Math.min(100, n));
}

const isDoneProgress = (row) => {
    const status = String(row?.status || '').toLowerCase();
    return status === 'completed' || status === 'passed' || row?.completion === true || Number(row?.progressPercent) >= 100;
};

/**
 * Lessons of a section-based course from the enrolment payload: active
 * sections in order, done = sections with a finished progress row.
 * Media courses keep their clips elsewhere, so they get no count here.
 */
export function lessonsOf(enrollment, tab) {
    const sections = (Array.isArray(enrollment?.course?.sections) ? enrollment.course.sections : [])
        .filter((section) => section && section.isActive !== false)
        .sort((a, b) => (Number(a.orderNo) || 0) - (Number(b.orderNo) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
    const total = sections.length;
    if (!total) return { total: 0, done: 0, next: null };
    if (tab === 'completed') return { total, done: total, next: null };
    const doneIds = new Set(
        (Array.isArray(enrollment?.learning_progress) ? enrollment.learning_progress : [])
            .filter(isDoneProgress)
            .map((row) => Number(row.sectionId)),
    );
    const done = sections.filter((section) => doneIds.has(Number(section.id))).length;
    const nextIndex = sections.findIndex((section) => !doneIds.has(Number(section.id)));
    return {
        total,
        done: tab === 'cancelled' ? 0 : done,
        next: nextIndex >= 0 ? { position: nextIndex + 1, title: String(sections[nextIndex].title || '').trim() } : null,
    };
}

/** `media: {clipsDone, clipsTotal}` from the API → lesson counts for a media course. */
function clipsOf(media, tab) {
    const total = Math.max(0, Math.floor(Number(media?.clipsTotal) || 0));
    if (!total) return { total: 0, done: 0, next: null };
    const done = tab === 'completed' ? total : tab === 'cancelled' ? 0 : Math.min(total, Math.max(0, Math.floor(Number(media?.clipsDone) || 0)));
    return { total, done, next: null };
}

/**
 * One GET /api/enrollments item → the row the pages draw. Explicit pick:
 * the API item also carries the learner record and asset paths, which must
 * not reach the browser. Round name, cover, media course, level, minutes and
 * clip counts come from the item's own fields (docs/specs/phase2-learner.md,
 * "Extra fields per item").
 *
 * cards: Map<id, catalogue card> (category fallback only)
 */
export function toCourseRow(enrollment, cards = new Map()) {
    const courseId = Number(enrollment?.courseId || enrollment?.course?.id || 0);
    const id = Number(enrollment?.id || 0);
    if (!Number.isInteger(courseId) || courseId <= 0 || !Number.isInteger(id) || id <= 0) return null;
    const tab = tabOf(enrollment.status);
    const card = cards instanceof Map ? cards.get(courseId) || null : null;
    const mediaCourseId = Number(enrollment.mediaCourseId) > 0 ? Number(enrollment.mediaCourseId) : null;
    const fact = {
        coverUrl: typeof enrollment.coverUrl === 'string' && enrollment.coverUrl ? enrollment.coverUrl : null,
        isMedia: Boolean(mediaCourseId),
        level: typeof enrollment.level === 'string' ? enrollment.level : null,
        estimatedMinutes: Number(enrollment.estimatedMinutes) > 0 ? Number(enrollment.estimatedMinutes) : null,
    };
    const roundName = typeof enrollment.roundName === 'string' ? enrollment.roundName.trim() : '';
    const round = roundName ? { name: roundName } : null;
    const certificate = enrollment.certificate && String(enrollment.certificate.status || '').toUpperCase() === 'ISSUED' && enrollment.certificate.verifyCode
        ? { code: String(enrollment.certificate.verifyCode), issuedAt: enrollment.certificate.issuedAt || null }
        : null;
    const categoryName = enrollment.course?.category || card?.category?.name || '';
    const categoryId = Number(enrollment.course?.categoryId ?? card?.category?.id ?? 0) || null;
    const progress = tab === 'completed' ? 100 : tab === 'cancelled' || tab === 'pending' ? 0 : clampPercent(enrollment.progress ?? enrollment.progressPercent);
    return {
        id,
        courseId,
        title: String(enrollment.course?.name || enrollment.course?.title || card?.title || '').trim(),
        category: categoryName ? { id: categoryId, name: categoryName } : null,
        level: fact.level || card?.level || null,
        tab,
        status: String(enrollment.status || '').toUpperCase(),
        progress,
        lessons: fact.isMedia ? clipsOf(enrollment.media, tab) : lessonsOf(enrollment, tab),
        isMedia: fact.isMedia,
        mediaCourseId,
        coverUrl: fact.coverUrl || card?.coverUrl || null,
        estimatedMinutes: fact.estimatedMinutes || Number(card?.estimatedMinutes) || null,
        hasCertificateOption: Boolean(enrollment.course?.certificate ?? enrollment.course?.hasCertificate),
        round,
        window: {
            start: enrollment.learningStartAt || null,
            end: enrollment.learningEndAt || null,
        },
        enrolledAt: enrollment.enrolledAt || null,
        lastActivityAt: tab === 'learning' || tab === 'completed' ? enrollment.lastActivityAt || null : null,
        startedAt: enrollment.startedAt || null,
        completedAt: enrollment.completedAt || null,
        certificate,
    };
}

const byRecent = (a, b) => timeOf(b.lastActivityAt || b.enrolledAt) - timeOf(a.lastActivityAt || a.enrolledAt) || b.id - a.id;

/** Rows in the chosen order (a new array). */
export function sortRows(rows, sort = DEFAULT_SORT) {
    const list = [...rows];
    if (sort === 'title') return list.sort((a, b) => a.title.localeCompare(b.title, 'th') || b.id - a.id);
    if (sort === 'enrolled') return list.sort((a, b) => timeOf(b.enrolledAt) - timeOf(a.enrolledAt) || b.id - a.id);
    if (sort === 'ending') {
        return list.sort((a, b) => {
            const ea = timeOf(a.window?.end);
            const eb = timeOf(b.window?.end);
            if (ea && eb) return ea - eb || b.id - a.id;
            if (ea) return -1;
            if (eb) return 1;
            return byRecent(a, b);
        });
    }
    return list.sort(byRecent);
}

/** { learning, completed, pending, cancelled } counts. */
export function countByTab(rows) {
    const counts = Object.fromEntries(TABS.map((tab) => [tab, 0]));
    for (const row of rows) counts[row.tab] = (counts[row.tab] || 0) + 1;
    return counts;
}

/** Days left in the learning window, or null when there is no end date. */
export function daysLeft(row, now) {
    return row?.window?.end ? daysUntil(row.window.end, now) : null;
}

/** True when the learning window has already closed. */
export function isExpired(row, now) {
    const left = daysLeft(row, now);
    return left !== null && left < 0;
}

/**
 * True when the learning window has not opened yet. The player refuses
 * LEARN_WINDOW_NOT_STARTED until then, so nothing may offer "เรียนต่อ".
 */
export function isNotStarted(row, now) {
    const start = timeOf(row?.window?.start);
    return Boolean(start) && start > new Date(now).getTime();
}

/**
 * What each row may do, by its status (ui-design-rules §4: never offer an
 * action the API would refuse). `primary` is the button in the row; `menu`
 * is the kebab list (empty → no kebab).
 */
export function rowActions(row, now) {
    if (row.tab === 'learning') {
        let primary = { kind: 'continue' };
        if (isExpired(row, now)) primary = { kind: 'course' };
        else if (isNotStarted(row, now)) primary = { kind: 'notStarted', date: row.window.start };
        return { primary, menu: ['course', 'results', 'separator', 'cancel'] };
    }
    if (row.tab === 'completed') {
        // Rewatch after completion: the player keeps a completed enrolment
        // open, even after its learning window (lib/media/access.js).
        return {
            primary: row.certificate ? { kind: 'certificate' } : { kind: 'course' },
            menu: row.certificate ? ['rewatch', 'course', 'results'] : ['rewatch', 'results'],
        };
    }
    if (row.tab === 'pending') return { primary: { kind: 'withdraw' }, menu: [] };
    return { primary: { kind: 'course' }, menu: [] };
}

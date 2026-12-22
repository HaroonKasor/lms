// Pure builders for the learner dashboard. No server imports, so the server
// loader, the views and Jest can all use them. Every number they return is
// derived from API data; nothing is invented.
import { continueHref, courseHref, daysLeft, isExpired, isNotStarted, sortRows } from '@/components/my-courses/rows';
import { timeOf } from '@/components/my-courses/dates';

export const LEARNING_CARDS = 4;
export const RECOMMENDATIONS = 4;
export const TASKS = 4;
export const CERTIFICATES = 2;

const byPopularity = (a, b) => (b.enrollmentCount || 0) - (a.enrollmentCount || 0) || b.id - a.id;

const WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/**
 * GET /api/me/learning-time?days=7 → the weekly card, or null when the body
 * is not usable (the card then shows its empty state). Days come oldest
 * first, zero-filled, as Bangkok calendar dates; the last one is today.
 * Every number is the API's: minutes per day, the total from totalSeconds.
 */
export function weeklyFromApi(body) {
    const days = Array.isArray(body?.days) ? body.days : [];
    const valid = days.filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day?.date || '')));
    if (!valid.length) return null;
    const rows = valid.slice(-7).map((day, index, list) => {
        const [y, m, d] = day.date.split('-').map(Number);
        const label = WEEKDAYS_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
        const minutes = Math.max(0, Math.round(Number(day.seconds) / 60) || Math.round(Number(day.minutes) || 0));
        return { key: day.date, label, minutes, today: index === list.length - 1 };
    });
    const totalFromSeconds = Number(body?.totalSeconds);
    const totalMinutes = Number.isFinite(totalFromSeconds) && totalFromSeconds >= 0
        ? Math.round(totalFromSeconds / 60)
        : rows.reduce((sum, day) => sum + day.minutes, 0);
    return {
        totalMinutes,
        averageMinutes: Math.round(totalMinutes / rows.length),
        todayMinutes: rows[rows.length - 1].minutes,
        days: rows,
    };
}

/**
 * GET /api/me/paths → the path the dashboard shows: in progress first, then
 * assigned, then completed (newest assignment first inside each); published
 * paths only. Returns { path, certificateIssued } for buildPath, or null.
 */
export function pickMyPath(paths) {
    const rank = { in_progress: 0, assigned: 1, completed: 2 };
    const chosen = (Array.isArray(paths) ? paths : [])
        .filter((item) => item && item.pathStatus === 'published' && rank[item.assignmentStatus] !== undefined && Array.isArray(item.courses))
        .sort((a, b) => rank[a.assignmentStatus] - rank[b.assignmentStatus] || timeOf(b.assignedAt) - timeOf(a.assignedAt))[0];
    if (!chosen) return null;
    return {
        path: {
            id: chosen.id,
            title: chosen.title,
            hasCertificate: Boolean(chosen.hasCertificate),
            courses: [...chosen.courses].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)).map((course) => ({ id: course.id, title: course.title })),
        },
        certificateIssued: chosen.certificate?.status === 'issued',
    };
}

/**
 * The course for the hero: the most recently active one the player will
 * open now (not expired, window already open).
 */
export function pickContinue(rows, now) {
    const learning = sortRows(rows.filter((row) => row.tab === 'learning'), 'recent');
    return learning.find((row) => !isExpired(row, now) && !isNotStarted(row, now)) || null;
}

/** In-progress rows still open for learning, for the "กำลังเรียน" cards, most recent first. */
export function learningRows(rows, now, limit = LEARNING_CARDS) {
    return sortRows(rows.filter((row) => row.tab === 'learning' && !isExpired(row, now)), 'recent').slice(0, limit);
}

/**
 * "ต้องทำให้เสร็จ": every learning deadline still ahead (the enrolment's
 * learning window end; start and registration dates are not deadlines)
 * and questionnaires a certificate waits for (GET /api/certificates pending
 * items with QUESTIONNAIRE_REQUIRED). Soonest deadline first.
 * Returns { items, total } — total counts every task, not only the ones shown.
 */
export function buildTasks({ rows, pendingCertificates = [], now, limit = TASKS }) {
    const tasks = [];
    for (const row of rows) {
        if (row.tab !== 'learning') continue;
        const left = daysLeft(row, now);
        if (left === null || left < 0) continue;
        tasks.push({
            key: `round-${row.id}`,
            kind: 'roundEnds',
            date: row.window.end,
            course: row.title,
            round: row.round?.name || '',
            daysLeft: left,
            href: isNotStarted(row, now) ? courseHref(row) : continueHref(row),
        });
    }
    const seen = new Set();
    for (const item of pendingCertificates) {
        const courseId = Number(item?.courseId);
        if (item?.reasonCode !== 'QUESTIONNAIRE_REQUIRED' || !courseId || seen.has(courseId)) continue;
        seen.add(courseId);
        tasks.push({
            key: `questionnaire-${courseId}`,
            kind: 'questionnaire',
            course: String(item.courseName || ''),
            round: '',
            daysLeft: null,
            href: `/courses/${courseId}`,
        });
    }
    tasks.sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
    return { items: tasks.slice(0, limit), total: tasks.length };
}

/** Issued certificates from GET /api/certificates, newest first, card fields only. */
export function latestCertificates(list, limit = CERTIFICATES) {
    return (Array.isArray(list) ? list : [])
        .filter((item) => item && item.id && String(item.status || '').toLowerCase() === 'issued' && item.verifyCode)
        .sort((a, b) => timeOf(b.issuedAt) - timeOf(a.issuedAt))
        .slice(0, limit)
        .map((item) => ({
            code: String(item.verifyCode),
            title: String(item.courseName || ''),
            isPath: Boolean(item.learningPathId),
            issuedAt: item.issuedAt || null,
        }));
}

/**
 * "เส้นทางของฉัน": the learner's path (their user_learning_paths row joined
 * with GET /api/paths) and where they are in it.
 * steps: [{ id, title, minutes, status, progress, enrolled, href }] where status is
 * 'done' (completed) | 'current' (learning) | 'pending' (awaiting approval) | 'next'.
 */
export function buildPath({ path, rows, cardsById = new Map(), certificateIssued = false }) {
    if (!path || !Array.isArray(path.courses) || !path.courses.length) return null;
    const byCourse = new Map(rows.filter((row) => row.tab !== 'cancelled').map((row) => [row.courseId, row]));
    const steps = path.courses.map((course) => {
        const id = Number(course.id);
        const row = byCourse.get(id) || null;
        const card = cardsById.get(id) || null;
        let status = 'next';
        if (row?.tab === 'completed') status = 'done';
        else if (row?.tab === 'learning') status = 'current';
        else if (row?.tab === 'pending') status = 'pending';
        return {
            id,
            title: card?.title || String(course.title || ''),
            minutes: Number(card?.estimatedMinutes) || null,
            status,
            progress: row && row.tab === 'learning' ? row.progress : 0,
            enrolled: Boolean(row),
            href: row && row.tab === 'learning' ? continueHref(row) : `/courses/${id}`,
        };
    });
    const done = steps.filter((step) => step.status === 'done').length;
    // "ไปต่อ": the first course being learned, else the first one not finished.
    const next = steps.find((step) => step.status === 'current') || steps.find((step) => step.status !== 'done') || null;
    return {
        id: Number(path.id),
        title: String(path.title || ''),
        hasCertificate: Boolean(path.hasCertificate),
        certificateIssued: Boolean(certificateIssued),
        steps,
        done,
        total: steps.length,
        next: next ? { href: next.href } : null,
        href: `/paths/${Number(path.id)}`,
    };
}

/**
 * Which of the learner's path rows to show: in progress first, then
 * assigned, then completed; newest first inside each. Only published paths.
 */
export function pickPathRow(pathRows, publishedIds) {
    const rank = { in_progress: 0, assigned: 1, completed: 2 };
    return (Array.isArray(pathRows) ? pathRows : [])
        .filter((row) => row && rank[row.status] !== undefined && publishedIds.has(Number(row.pathId)))
        .sort((a, b) => rank[a.status] - rank[b.status] || timeOf(b.assignedAt) - timeOf(a.assignedAt))[0] || null;
}

/**
 * "แนะนำสำหรับคุณ" from the public catalogue, with the real reason:
 * the next courses of the learner's path, then courses in the category of
 * a course they finished, then of one they are learning, then the most
 * popular. Never a course they already have.
 */
export function buildRecommendations({ cards, rows, path = null, limit = RECOMMENDATIONS }) {
    const owned = new Set(rows.map((row) => row.courseId));
    const picked = new Map();
    const add = (card, reason) => {
        if (!card || owned.has(card.id) || picked.has(card.id) || picked.size >= limit) return;
        picked.set(card.id, { card, reason });
    };
    const cardsById = new Map(cards.map((card) => [card.id, card]));
    const popular = [...cards].sort(byPopularity);

    if (path) {
        for (const step of path.steps) if (step.status !== 'done' && !step.enrolled) add(cardsById.get(step.id), { kind: 'path', title: path.title });
    }
    const byRecent = sortRows(rows, 'recent');
    for (const tab of ['completed', 'learning']) {
        for (const row of byRecent.filter((item) => item.tab === tab && item.category?.id)) {
            for (const card of popular) {
                if (card.category?.id === row.category.id) add(card, { kind: tab, title: row.title });
            }
        }
    }
    for (const card of popular) add(card, { kind: 'popular' });
    return [...picked.values()];
}

/** B2.1b: the most popular beginner (or all-level) courses, else the most popular. */
export function beginnerCourses(cards, limit = LEARNING_CARDS) {
    const popular = [...cards].sort(byPopularity);
    const easy = popular.filter((card) => card.level === 'beginner' || card.level === 'all');
    return (easy.length ? easy : popular).slice(0, limit);
}

/** Catalogue card fields the dashboard cards draw (nothing else reaches the browser). */
export function cardView(card) {
    return {
        id: card.id,
        title: card.title,
        category: card.category ? { id: card.category.id, name: card.category.name } : null,
        level: card.level || null,
        free: Boolean(card.free),
        coverUrl: card.coverUrl || null,
        estimatedMinutes: card.estimatedMinutes || null,
        enrollmentCount: card.enrollmentCount || 0,
    };
}

/** Course card fields for one of the learner's rows (a window not open yet links to the course page). */
export function rowCardView(row, now) {
    return {
        id: row.courseId,
        title: row.title,
        category: row.category,
        level: row.level,
        coverUrl: row.coverUrl,
        estimatedMinutes: row.estimatedMinutes,
        lessonCount: row.lessons.total || null,
        href: now && isNotStarted(row, now) ? courseHref(row) : continueHref(row),
        progress: { percent: row.progress, done: row.lessons.total ? Math.min(row.lessons.total, row.lessons.done + 1) : undefined, total: row.lessons.total || undefined },
    };
}

// Server-only data for /dashboard (B2.1 / B2.1b). Never import this file
// from a client component.
//
// Sources (all in-process, no HTTP hop):
//   GET /api/enrollments            the learner's courses (via my-courses/data)
//   GET /api/certificates           latest certificates + questionnaire tasks
//   GET /api/me/paths               the learner's own path, its courses and certificate
//   GET /api/me/learning-time?days=7   minutes per day for the weekly card
//   GET /api/paths                  published path count (B2.1b start card)
//   GET /api/media-courses/[id]/player   next clip of the hero course (media only)
//   GET /api/assessments/[slug]     question count for the B2.1b start card
//   public catalogue cards          covers, minutes, recommendations
import { cache } from 'react';
import { GET as getCertificatesRoute } from '@/app/api/certificates/route';
import { GET as getPathsRoute } from '@/app/api/paths/route';
import { GET as getMyPathsRoute } from '@/app/api/me/paths/route';
import { GET as getLearningTimeRoute } from '@/app/api/me/learning-time/route';
import { GET as getPlayerRoute } from '@/app/api/media-courses/[id]/player/route';
import { GET as getAssessmentRoute } from '@/app/api/assessments/[slug]/route';
import { cookieHeader, internalRequest, loadCourseRows, readJson } from '@/components/my-courses/data';
import { continueHref, courseHref } from '@/components/my-courses/rows';
import {
    beginnerCourses,
    buildPath,
    buildRecommendations,
    buildTasks,
    cardView,
    latestCertificates,
    learningRows,
    pickContinue,
    pickMyPath,
    rowCardView,
    weeklyFromApi,
} from './home';

const ASSESSMENT_SLUG = 'office-skills-assessment';

const settle = async (promise, fallback, what) => {
    try {
        return await promise;
    } catch (error) {
        console.error(`[dashboard] ${what} failed`, { name: error?.name, code: error?.code, status: error?.status });
        return fallback;
    }
};

async function readRoute(responsePromise, what) {
    const response = await responsePromise;
    if (!response.ok) throw Object.assign(new Error(`${what} answered ${response.status}`), { status: response.status });
    return readJson(response);
}

/** Hero facts for a media course from its player route: clip n of total, clips and minutes left. */
async function mediaNext(row, mediaCourseId, cookie) {
    const body = await readRoute(
        getPlayerRoute(internalRequest(`/api/media-courses/${mediaCourseId}/player?courseId=${Number(row.courseId)}`, cookie), { params: Promise.resolve({ id: String(mediaCourseId) }) }),
        'player',
    );
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!items.length) return null;
    const resumeId = String(body?.resume?.mediaCourseItemId ?? '');
    const index = Math.max(0, items.findIndex((item) => String(item.id) === resumeId));
    const open = items.filter((item) => !item.progress?.completed);
    const seconds = open.reduce((sum, item) => sum + Math.max(0, (Number(item.mediaItem?.durationSec) || 0) - (Number(item.progress?.maxPositionSec) || 0)), 0);
    return {
        clip: { position: index + 1, total: items.length, title: String(items[index]?.mediaItem?.title || '') },
        remaining: { lessons: open.length, minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0 },
    };
}

async function buildHero(row, cookie) {
    if (!row) return null;
    const mediaCourseId = row.mediaCourseId || null;
    let clip = null;
    let remaining = null;
    if (row.isMedia && mediaCourseId) {
        const media = await settle(mediaNext(row, mediaCourseId, cookie), null, 'hero player');
        clip = media?.clip || null;
        remaining = media?.remaining || null;
    } else if (row.lessons.total) {
        const next = row.lessons.next;
        clip = next ? { position: next.position, total: row.lessons.total, title: next.title } : null;
        remaining = { lessons: row.lessons.total - row.lessons.done, minutes: 0 };
    }
    return {
        course: { id: row.courseId, title: row.title, coverUrl: row.coverUrl },
        progress: row.progress,
        clip,
        remaining,
        continueHref: continueHref(row),
        courseHref: courseHref(row),
    };
}

async function loadCertificates(cookie) {
    const list = await readRoute(getCertificatesRoute(internalRequest('/api/certificates', cookie)), 'certificates');
    return Array.isArray(list) ? list : [];
}

async function loadPaths() {
    const list = await readRoute(getPathsRoute(new Request('http://learner.internal/api/paths')), 'paths');
    return Array.isArray(list) ? list : [];
}

async function loadMyPaths(cookie) {
    const body = await readRoute(getMyPathsRoute(internalRequest('/api/me/paths', cookie)), 'my paths');
    return Array.isArray(body?.paths) ? body.paths : [];
}

async function loadWeekly(cookie) {
    const body = await readRoute(getLearningTimeRoute(internalRequest('/api/me/learning-time?days=7', cookie)), 'learning time');
    return weeklyFromApi(body);
}

async function loadAssessmentFacts() {
    const body = await readRoute(
        getAssessmentRoute(new Request(`http://learner.internal/api/assessments/${ASSESSMENT_SLUG}`), { params: Promise.resolve({ slug: ASSESSMENT_SLUG }) }),
        'assessment',
    );
    return {
        questions: Array.isArray(body?.questions) ? body.questions.length : 0,
        minutes: Number(body?.estimatedMinutes) || null,
    };
}

/**
 * One dashboard section: a promise that always settles to { ok: true, value }
 * or { ok: false }, so a failing source fails only its own panel (the
 * product keeps every dashboard panel loading and retrying on its own).
 */
function section(promise, what) {
    return Promise.resolve(promise).then(
        (value) => ({ ok: true, value }),
        (error) => {
            console.error(`[dashboard] ${what} failed`, { name: error?.name, code: error?.code, status: error?.status });
            return { ok: false };
        },
    );
}

/**
 * Everything the dashboard draws, for the signed-in `viewer`.
 * { status: 'error' }                        the course list failed (the page retries)
 * | { status: 'ok', kind: 'new', start, popular }
 * | { status: 'ok', kind: 'active', now, learning, hero, weekly, path, tasks, certificates, recommendations }
 * In the active shape every section except `learning` is a promise of
 * { ok, value }: the page streams each one into its own Suspense boundary.
 */
export const loadDashboard = cache(async () => {
    const cookie = await cookieHeader();
    const courses = await loadCourseRows();
    if (courses.status !== 'ok') return { status: 'error' };
    const { rows, cards = [] } = courses;
    const cardsById = new Map(cards.map((card) => [card.id, card]));
    const now = new Date().toISOString();

    if (!rows.length) {
        const [assessment, paths] = await Promise.all([
            settle(loadAssessmentFacts(), null, 'assessment'),
            settle(loadPaths(), [], 'paths'),
        ]);
        return {
            status: 'ok',
            kind: 'new',
            now,
            start: {
                assessment,
                pathCount: paths.length,
                courseCount: cards.length,
                allFree: cards.length > 0 && cards.every((card) => card.free),
            },
            popular: beginnerCourses(cards).map(cardView),
        };
    }

    const certificates = loadCertificates(cookie);
    const myPath = loadMyPaths(cookie).then((list) => {
        const mine = pickMyPath(list);
        return mine ? buildPath({ path: mine.path, rows, cardsById, certificateIssued: mine.certificateIssued }) : null;
    });
    // Recommendations only borrow the path for their reasons; without it they still stand.
    const pathForRecommendations = myPath.catch(() => null);

    return {
        status: 'ok',
        kind: 'active',
        now,
        learning: learningRows(rows, now).map((row) => rowCardView(row, now)),
        hero: section(buildHero(pickContinue(rows, now), cookie), 'hero'),
        weekly: section(loadWeekly(cookie), 'learning time'),
        path: section(myPath, 'my paths'),
        tasks: section(
            certificates.then((list) => buildTasks({ rows, pendingCertificates: list.filter((item) => item?.status === 'pending'), now })),
            'tasks',
        ),
        certificates: section(certificates.then(latestCertificates), 'certificates'),
        recommendations: section(
            pathForRecommendations.then((path) => buildRecommendations({ cards, rows, path }).map(({ card, reason }) => ({ course: cardView(card), reason }))),
            'recommendations',
        ),
    };
});

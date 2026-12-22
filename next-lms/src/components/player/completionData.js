// Server-only data for /courses/[id]/complete (B5.1). Never import this file
// from a client component.
//
// Reads through the documented route handlers with the viewer's cookie:
//   GET /api/courses/[id]                 title, certificate flag, media course
//   GET /api/enrollments?courseId=[id]    must be COMPLETED; completedAt
//   GET /api/media-courses/[mid]/player   clips watched, watched seconds
//   GET /api/certificates                 issued / held certificate for the course
//   GET /api/courses/[id]/questionnaire   questionnaire status
//   GET /api/course-reviews?courseId      the learner's own rating (`mine`)
// plus the public catalogue for "คอร์สฟรีที่น่าเรียนต่อ".

import { cookies } from 'next/headers';
import { getCookieStoreSession } from '@/lib/server/auth';
import { loadCourse, loadReviews } from '@/components/course-detail/data';
import { listPublicCourses, toCourseCard } from '@/lib/server/public-catalogue';
import { GET as getPlayerRoute } from '@/app/api/media-courses/[id]/player/route';
import { GET as getCertificatesRoute } from '@/app/api/certificates/route';
import { GET as getQuestionnaireRoute } from '@/app/api/courses/[id]/questionnaire/route';
import { cookieHeader, internalRequest, isActiveEnrolment, readEnrolment, readJson, sanitizePlayer } from './data';
import { pickCertificate } from './completion';

export const RELATED_LIMIT = 3;
const QUESTIONNAIRE_STATUS = new Set(['NOT_REQUIRED', 'AVAILABLE', 'ALREADY_ANSWERED', 'NOT_ELIGIBLE']);

const settle = async (promise, fallback) => {
    try {
        return await promise;
    } catch (error) {
        console.error('[completion] block failed', { name: error?.name, code: error?.code });
        return fallback;
    }
};

async function loadClips(mediaCourseId, cookie) {
    const response = await getPlayerRoute(internalRequest(`/api/media-courses/${mediaCourseId}/player`, cookie), {
        params: Promise.resolve({ id: String(mediaCourseId) }),
    });
    if (!response.ok) return null;
    const body = await readJson(response);
    if (!body) return null;
    const player = sanitizePlayer(body);
    const watchedSeconds = (Array.isArray(body.progress) ? body.progress : [])
        .reduce((sum, row) => sum + Math.max(0, Number(row?.watchedSeconds) || 0), 0);
    return {
        done: player.items.filter((item) => item.completed).length,
        total: player.items.length,
        watchedSeconds,
    };
}

async function loadCertificate(courseId, cookie) {
    const response = await getCertificatesRoute(internalRequest('/api/certificates', cookie));
    if (!response.ok) return { status: 'error' };
    const row = pickCertificate(await readJson(response), courseId);
    if (!row) return { status: 'ok', certificate: null };
    // Only what the page needs: never the recipient name or ids.
    return {
        status: 'ok',
        certificate: {
            status: row.status === 'issued' ? 'issued' : 'pending',
            verifyCode: row.status === 'issued' ? String(row.verifyCode || '') : null,
            reasonCode: row.reasonCode ? String(row.reasonCode) : null,
        },
    };
}

async function loadQuestionnaire(courseId, cookie) {
    const response = await getQuestionnaireRoute(internalRequest(`/api/courses/${courseId}/questionnaire`, cookie), {
        params: Promise.resolve({ id: String(courseId) }),
    });
    if (!response.ok) return null;
    const body = await readJson(response);
    if (!body || !QUESTIONNAIRE_STATUS.has(body.status)) return null;
    return { status: body.status, requiredForCertificate: body.requiredForCertificate === true };
}

async function loadRelated(course) {
    const cards = (await listPublicCourses()).map(toCourseCard).filter((card) => card.id !== Number(course.id));
    const byPopularity = (a, b) => (b.enrollmentCount || 0) - (a.enrollmentCount || 0) || b.id - a.id;
    const sameCategory = course.category ? cards.filter((card) => card.category?.id === course.category.id).sort(byPopularity) : [];
    const others = cards.filter((card) => !sameCategory.includes(card)).sort(byPopularity);
    return [...sameCategory, ...others].slice(0, RELATED_LIMIT);
}

/**
 * { status: 'ok', ... } | 'unauthenticated' | 'notFound' | 'notEnrolled' |
 * { status: 'notCompleted', isMedia } | 'error'
 */
export async function loadCompletionPage(courseId) {
    let session = null;
    try {
        session = await getCookieStoreSession(await cookies());
    } catch (error) {
        console.error('[completion] session lookup failed', { name: error?.name, code: error?.code });
        return { status: 'error' };
    }
    if (!session?.uid) return { status: 'unauthenticated' };

    const courseResult = await loadCourse(courseId);
    if (courseResult.status === 'notFound') return { status: 'notFound' };
    if (courseResult.status !== 'ok') return { status: 'error' };
    const course = courseResult.course;
    const mediaCourseId = Number(course.mediaCourseId) > 0 ? Number(course.mediaCourseId) : null;
    const cookie = await cookieHeader();

    let enrolment;
    try {
        enrolment = await readEnrolment(courseId, cookie);
    } catch (error) {
        console.error('[completion] enrolment lookup failed', { name: error?.name, code: error?.code });
        return { status: 'error' };
    }
    if (enrolment.status === 'unauthenticated') return { status: 'unauthenticated' };
    if (enrolment.status !== 'ok') return { status: 'error' };
    if (!isActiveEnrolment(enrolment.row)) return { status: 'notEnrolled' };
    if (String(enrolment.row.status).toUpperCase() !== 'COMPLETED') return { status: 'notCompleted', isMedia: Boolean(mediaCourseId) };

    const [clips, certificate, questionnaire, reviews, related] = await Promise.all([
        mediaCourseId ? settle(loadClips(mediaCourseId, cookie), null) : null,
        settle(loadCertificate(courseId, cookie), { status: 'error' }),
        settle(loadQuestionnaire(courseId, cookie), null),
        loadReviews(courseId, { pageSize: 1, cookie }),
        settle(loadRelated(course), []),
    ]);
    const mine = reviews.status === 'ok' ? reviews.data?.mine : null;

    return {
        status: 'ok',
        course: { id: Number(course.id), title: String(course.title || ''), hasCertificate: Boolean(course.hasCertificate), isMedia: Boolean(mediaCourseId) },
        completedAt: enrolment.row.completedAt || null,
        clips,
        certificate: certificate.status === 'ok' ? certificate.certificate : null,
        certificateError: certificate.status !== 'ok',
        questionnaire,
        myReview: mine && Number(mine.id) > 0 ? { id: Number(mine.id), rating: Math.max(0, Math.min(5, Number(mine.rating) || 0)) } : null,
        related,
    };
}

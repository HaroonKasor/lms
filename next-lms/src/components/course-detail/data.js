// Server-only data for /courses/[id] and /courses/[id]/reviews. Never import
// this file from a client component.
//
// Every public block is read through the documented API route handlers,
// called in-process (no HTTP hop, same shapes as the contract):
//   GET /api/courses/[id]          course detail (visibility decided there)
//   GET /api/enrollments?courseId  the signed-in learner's own enrolment
//   GET /api/course-reviews        summary + list + `mine`
//   GET /api/paths/[id]            the path timeline
//   GET /api/instructors/[id]      instructor course count
// The catalogue cards (cover, minutes) come from public-catalogue, like the
// landing page.
//
// The cover, `mediaCourseId`, each round's approval mode and seats taken,
// and the public prerequisites are fields of GET /api/courses/[id]
// (`readEnrolmentFacts` derives them from it, no database read). They only
// pick which card to draw; enrolment itself is decided by POST /api/enrollments.

import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getCookieStoreSession } from '@/lib/server/auth';
import { getUserDisplayName } from '@/lib/server/enterprise-context';
import { listPublicCourses, toCourseCard } from '@/lib/server/public-catalogue';
import { GET as getCourseRoute } from '@/app/api/courses/[id]/route';
import { GET as getEnrollmentsRoute } from '@/app/api/enrollments/route';
import { GET as getReviewsRoute } from '@/app/api/course-reviews/route';
import { GET as getPathRoute } from '@/app/api/paths/[id]/route';
import { GET as getInstructorRoute } from '@/app/api/instructors/[id]/route';

const ORIGIN = 'http://course-detail.internal';
const RESERVED = ['enrolled', 'in_progress', 'pending'];
export const RELATED_LIMIT = 4;
export const DETAIL_REVIEWS = 3;
export const REVIEWS_PAGE_SIZE = 10;

/** "46" → 46; anything that is not a plain positive id → null. */
export function parseCourseId(raw) {
    const text = String(raw ?? '');
    if (!/^\d{1,10}$/.test(text)) return null;
    const id = Number(text);
    return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

async function cookieHeader() {
    try {
        return (await headers()).get('cookie') || '';
    } catch {
        return '';
    }
}

function internalRequest(path, cookie = '') {
    return new NextRequest(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });
}

async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

/** Shell header user from the session cookie (layout only, never an access check). */
export const getViewer = cache(async () => {
    try {
        const session = await getCookieStoreSession(await cookies());
        if (!session?.uid) return null;
        const user = await prisma.user.findUnique({
            where: { id: session.uid },
            // email: the viewer's own, for the account menu header (B9.1).
            select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true, avatarUrl: true } } },
        });
        if (!user) return null;
        return {
            id: Number(user.id),
            username: user.username || '',
            fullName: getUserDisplayName(user) || user.username || '',
            role: session.role,
            avatar: user.profile?.avatarUrl || null,
            email: user.email || '',
        };
    } catch (error) {
        console.error('[course-detail] session lookup failed', { name: error?.name, code: error?.code });
        return null;
    }
});

/** { status: 'ok', course } | { status: 'notFound' } | { status: 'error' } — deduped per request. */
export const loadCourse = cache(async (id) => {
    try {
        const response = await getCourseRoute(internalRequest(`/api/courses/${id}`), { params: Promise.resolve({ id: String(id) }) });
        if (response.status === 404 || response.status === 400) return { status: 'notFound' };
        if (!response.ok) return { status: 'error' };
        const course = await readJson(response);
        return course ? { status: 'ok', course } : { status: 'error' };
    } catch (error) {
        console.error('[course-detail] course load failed', { id, name: error?.name, code: error?.code });
        return { status: 'error' };
    }
});

/**
 * Cover, media flag, per-round approval + seats taken, public prerequisites,
 * from a course detail record (GET /api/courses/[id]). Pure.
 */
export function factsFromCourse(course) {
    if (!course) return null;
    const rounds = new Map((Array.isArray(course.rounds) ? course.rounds : []).map((round) => [Number(round.id), {
        approval: round.approvalMode === 'manual',
        seatsTaken: Math.max(0, Number(round.seatsTaken) || 0),
    }]));
    const prerequisites = (Array.isArray(course.prerequisites) ? course.prerequisites : [])
        .filter((item) => Number(item?.id) > 0)
        .map((item) => ({ id: Number(item.id), title: String(item.title || '') }));
    return {
        coverUrl: course.coverUrl || null,
        isMedia: course.mediaCourseId !== null && course.mediaCourseId !== undefined,
        rounds,
        prerequisites,
    };
}

/** The same facts for a course id (the course read is deduped per request). */
export const readEnrolmentFacts = cache(async (id) => {
    const result = await loadCourse(id);
    return result.status === 'ok' ? factsFromCourse(result.course) : null;
});

/** The learner's own enrolment for this course (only the fields the card uses). */
async function loadEnrollment(id, cookie) {
    const response = await getEnrollmentsRoute(internalRequest(`/api/enrollments?courseId=${id}`, cookie));
    if (response.status === 401 || response.status === 403) return { status: 'ok', enrollment: null };
    if (!response.ok) return { status: 'error', enrollment: null };
    const list = await readJson(response);
    const row = Array.isArray(list) ? list.find((item) => Number(item?.courseId) === id) : null;
    if (!row) return { status: 'ok', enrollment: null };
    const certificates = Array.isArray(row.certificates) ? row.certificates : row.certificate ? [row.certificate] : [];
    // Explicit pick: the API row also carries the user record, which must not
    // reach the browser.
    return {
        status: 'ok',
        enrollment: {
            id: Number(row.id),
            status: row.status,
            cohortId: row.cohort_id ? Number(row.cohort_id) : null,
            enrolledAt: row.enrolledAt || null,
            learningStartAt: row.learningStartAt || null,
            learningEndAt: row.learningEndAt || null,
            progressPercent: Math.max(0, Math.min(100, Math.round(Number(row.progressPercent ?? row.progress ?? 0) || 0))),
            hasCertificate: certificates.length > 0,
            // The issued certificate's code, so "ดูใบประกาศ" opens that certificate, not the whole list.
            certificateCode: certificates.find((item) => String(item?.status || '').toUpperCase() === 'ISSUED' && typeof item?.verifyCode === 'string')?.verifyCode || null,
        },
    };
}

/**
 * Prerequisites the signed-in learner has not completed yet, by the rule
 * POST /api/enrollments enforces (an enrolment with status completed in the
 * prerequisite course). Read from the learner's own GET /api/enrollments.
 * null when it cannot be read: the card then leaves the check to the server.
 */
async function loadMissingPrerequisites(prerequisites, cookie) {
    if (!prerequisites.length) return [];
    const response = await getEnrollmentsRoute(internalRequest('/api/enrollments', cookie));
    if (!response.ok) return null;
    const list = await readJson(response);
    if (!Array.isArray(list)) return null;
    const completed = new Set(list.filter((row) => String(row?.status || '').toUpperCase() === 'COMPLETED').map((row) => Number(row?.courseId)));
    return prerequisites.filter((item) => !completed.has(item.id)).map((item) => ({ id: item.id, title: item.title }));
}

/** GET /api/course-reviews for this course, with the viewer's cookie for `mine`. */
export async function loadReviews(id, { page = 1, pageSize = REVIEWS_PAGE_SIZE, sort = 'newest', cookie } = {}) {
    try {
        const query = new URLSearchParams({ courseId: String(id), page: String(page), pageSize: String(pageSize), sort });
        const response = await getReviewsRoute(internalRequest(`/api/course-reviews?${query}`, cookie ?? await cookieHeader()));
        if (!response.ok) return { status: 'error', data: null };
        return { status: 'ok', data: await readJson(response) };
    } catch (error) {
        console.error('[course-detail] reviews load failed', { id, name: error?.name, code: error?.code });
        return { status: 'error', data: null };
    }
}

async function loadPathTimeline(pathRef, cardsById) {
    if (!pathRef?.id) return null;
    try {
        const response = await getPathRoute(internalRequest(`/api/paths/${pathRef.id}`), { params: Promise.resolve({ id: String(pathRef.id) }) });
        if (!response.ok) return null;
        const path = await readJson(response);
        if (!path) return null;
        const courses = (path.courses || []).map((course) => {
            const card = cardsById.get(Number(course.id));
            return {
                id: Number(course.id),
                title: card?.title || course.title,
                coverUrl: card?.coverUrl || null,
                estimatedMinutes: card?.estimatedMinutes || null,
                public: Boolean(card),
            };
        });
        return { id: Number(path.id), title: path.title, hasCertificate: Boolean(path.hasCertificate), courses };
    } catch {
        return null;
    }
}

async function loadInstructorCourseCount(instructorId) {
    if (!instructorId) return null;
    try {
        const response = await getInstructorRoute(internalRequest(`/api/instructors/${instructorId}`), { params: Promise.resolve({ id: String(instructorId) }) });
        if (!response.ok) return null;
        const body = await readJson(response);
        const count = Number(body?.courseCount ?? body?.courses?.length);
        return Number.isFinite(count) ? count : null;
    } catch {
        return null;
    }
}

const settle = async (promise, fallback) => {
    try {
        return await promise;
    } catch (error) {
        console.error('[course-detail] block failed', { name: error?.name, code: error?.code });
        return fallback;
    }
};

/**
 * Everything the detail page needs. The course itself must already be loaded
 * (the page calls notFound() before this). Secondary blocks degrade to empty
 * on failure; the enrolment block reports its own error so the card can offer
 * a retry instead of a wrong state.
 */
export async function loadCourseDetail(course) {
    const id = Number(course.id);
    const cookie = await cookieHeader();
    const viewer = await getViewer();
    const [facts, enrollmentResult, reviews, cards] = await Promise.all([
        settle(readEnrolmentFacts(id), null),
        viewer ? settle(loadEnrollment(id, cookie), { status: 'error', enrollment: null }) : { status: 'ok', enrollment: null },
        loadReviews(id, { pageSize: DETAIL_REVIEWS, cookie }),
        settle(listPublicCourses().then((rows) => rows.map(toCourseCard)), []),
    ]);
    const cardsById = new Map(cards.map((card) => [card.id, card]));
    const prerequisites = facts?.prerequisites || [];
    const [path, instructorCourseCount, missingPrerequisites] = await Promise.all([
        loadPathTimeline(course.paths?.[0], cardsById),
        loadInstructorCourseCount(course.instructors?.[0]?.id),
        viewer && prerequisites.length ? settle(loadMissingPrerequisites(prerequisites, cookie), null) : [],
    ]);

    const rounds = (course.rounds || []).map((round) => {
        const extra = facts?.rounds?.get(Number(round.id)) || {};
        return {
            id: Number(round.id),
            name: round.name || '',
            startAt: round.startAt || null,
            endAt: round.endAt || null,
            registrationStart: round.registrationStart || null,
            registrationEnd: round.registrationEnd || null,
            maxLearners: round.maxLearners ?? null,
            seatsTaken: extra.seatsTaken ?? 0,
            approval: Boolean(extra.approval),
        };
    });

    const related = cards
        .filter((card) => card.id !== id && course.category && card.category?.id === course.category.id)
        .sort((a, b) => (b.enrollmentCount || 0) - (a.enrollmentCount || 0) || b.id - a.id)
        .slice(0, RELATED_LIMIT);

    return {
        course: {
            ...course,
            coverUrl: facts?.coverUrl || cardsById.get(id)?.coverUrl || null,
            isMedia: Boolean(facts?.isMedia),
            prerequisites: facts?.prerequisites || [],
        },
        rounds,
        enrollment: enrollmentResult.enrollment,
        enrollmentError: enrollmentResult.status === 'error',
        missingPrerequisites,
        reviews: reviews.status === 'ok' ? reviews.data : null,
        reviewsError: reviews.status === 'error',
        path,
        instructorCourseCount,
        related,
        viewer,
        now: new Date().toISOString(),
    };
}

/** Reviews page data: course (already loaded), first page, viewer, eligibility. */
export async function loadReviewsPage(course) {
    const id = Number(course.id);
    const cookie = await cookieHeader();
    const viewer = await getViewer();
    const [reviews, enrollmentResult, facts] = await Promise.all([
        loadReviews(id, { cookie }),
        viewer ? settle(loadEnrollment(id, cookie), { status: 'error', enrollment: null }) : { status: 'ok', enrollment: null },
        settle(readEnrolmentFacts(id), null),
    ]);
    return {
        course: { ...course, coverUrl: facts?.coverUrl || null },
        reviews: reviews.status === 'ok' ? reviews.data : null,
        reviewsError: reviews.status === 'error',
        enrollment: enrollmentResult.enrollment,
        viewer,
    };
}

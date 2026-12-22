import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRequestSession, requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { isPublicCourse, PUBLIC_VISIBILITY_SELECT } from '@/lib/server/public-catalogue';
import { PUBLIC_USER_SELECT, toPublicUser } from '@/lib/server/public-user';

const WRITE_LIMIT = { windowMs: 60 * 1000, maxAttempts: 20 };

function reviewError(status, code, message, field) {
    return codedError(status, code, message, field);
}

function parseCourseId(value) {
    const result = parsePositiveInt(value, { min: 1, field: 'courseId' });
    return result.error ? null : result.value;
}

function parseBodyCourseId(value, field) {
    if (value === undefined) return null;
    const result = parsePositiveInt(value, { min: 1, field });
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && !result.error ? result.value : null;
}

function parseReviewInput(body, { partial = false } = {}) {
    const hasRating = Object.prototype.hasOwnProperty.call(body || {}, 'rating');
    const hasComment = Object.prototype.hasOwnProperty.call(body || {}, 'comment');
    if (!partial && !hasRating) return { error: reviewError(400, 'INVALID_RATING', 'Rating must be an integer from 1 to 5.', 'rating') };
    if (partial && !hasRating && !hasComment) return { error: reviewError(400, 'INVALID_REVIEW', 'Rating or comment is required.') };
    let rating;
    if (hasRating) {
        rating = body.rating;
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return { error: reviewError(400, 'INVALID_RATING', 'Rating must be an integer from 1 to 5.', 'rating') };
        }
    }
    let comment;
    if (hasComment || !partial) {
        if (body.comment !== undefined && body.comment !== null && typeof body.comment !== 'string') {
            return { error: reviewError(400, 'INVALID_COMMENT', 'Comment must be a string.', 'comment') };
        }
        comment = (body.comment ?? '').trim();
        if (comment.length > 1000) return { error: reviewError(400, 'INVALID_COMMENT', 'Comment must be 1,000 characters or fewer.', 'comment') };
    }
    return { value: { ...(hasRating ? { rating } : {}), ...(hasComment || !partial ? { comment: comment || null } : {}) } };
}

function toItem(review) {
    return {
        id: Number(review.id),
        rating: Number(review.rating),
        comment: review.review_text || '',
        createdAt: review.created_at,
        updatedAt: review.updatedAt,
        reviewer: (() => {
            const user = toPublicUser(review.user);
            return { name: user?.name || 'ผู้เรียน', avatarUrl: user?.avatarUrl || null };
        })(),
    };
}

function summary(reviews) {
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const review of reviews) distribution[Number(review.rating)] += 1;
    const count = reviews.length;
    return {
        average: count ? Number((reviews.reduce((total, review) => total + Number(review.rating), 0) / count).toFixed(1)) : 0,
        count,
        distribution,
    };
}

async function publicCourse(courseId, organizationId) {
    const course = await prisma.course.findFirst({
        where: { id: courseId, organization_id: organizationId },
        select: { id: true, ...PUBLIC_VISIBILITY_SELECT },
    });
    return isPublicCourse(course) ? course : null;
}

function writeAllowed(session) {
    return takeRateLimitToken({
        key: `course-reviews:${session.uid}`,
        ...WRITE_LIMIT,
    });
}

const REVIEW_SELECT = {
    id: true,
    course_id: true,
    user_id: true,
    enrollment_id: true,
    rating: true,
    review_text: true,
    is_public: true,
    created_at: true,
    updatedAt: true,
};

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const courseId = parseCourseId(searchParams.get('courseId'));
        if (!courseId && !searchParams.has('courseId')) {
            const { session, response } = await requireSession(request);
            if (response) return codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
            const organizationId = await ensureDefaultOrganization();
            const enrollments = await prisma.enrollment.findMany({
                where: { userId: session.uid, organization_id: organizationId, status: 'completed' },
                select: { id: true, courseId: true, completedAt: true, courses: { select: { title: true } } },
            });
            const reviews = enrollments.length ? await prisma.course_reviews.findMany({
                where: { user_id: session.uid, enrollment_id: { in: enrollments.map((row) => row.id) } },
                select: { enrollment_id: true, rating: true, review_text: true, created_at: true },
            }) : [];
            const byEnrollment = new Map(reviews.map((row) => [String(row.enrollment_id), row]));
            return NextResponse.json(enrollments.map((enrollment) => {
                const review = byEnrollment.get(String(enrollment.id));
                return {
                    enrollmentId: Number(enrollment.id), courseId: Number(enrollment.courseId),
                    courseName: enrollment.courses?.title || 'Course', completedAt: enrollment.completedAt || null,
                    hasReview: Boolean(review), rating: review?.rating ? Number(review.rating) : null,
                    reviewText: review?.review_text || '', reviewedAt: review?.created_at || null,
                };
            }));
        }
        if (!courseId) return reviewError(400, 'INVALID_COURSE_ID', 'Course id is required.', 'courseId');
        const pageResult = parsePositiveInt(searchParams.get('page'), { fallback: 1, max: 10000, field: 'page' });
        const sizeResult = parsePositiveInt(searchParams.get('pageSize'), { fallback: 10, max: 50, field: 'pageSize' });
        if (pageResult.error || sizeResult.error) return reviewError(400, 'INVALID_PAGINATION', 'Page and pageSize are invalid.', pageResult.error || sizeResult.error);
        const sort = searchParams.get('sort') || 'newest';
        if (!['newest', 'highest', 'lowest'].includes(sort)) return reviewError(400, 'INVALID_SORT', 'Sort is invalid.', 'sort');
        const ratingParam = searchParams.get('rating');
        let rating = null;
        if (ratingParam !== null) {
            if (!/^[1-5]$/.test(ratingParam)) {
                return reviewError(400, 'INVALID_RATING_FILTER', 'Rating must be an integer from 1 to 5.', 'rating');
            }
            rating = Number(ratingParam);
        }
        const organizationId = await ensureDefaultOrganization();
        if (!await publicCourse(courseId, organizationId)) return reviewError(404, 'NOT_FOUND', 'Course not found.');
        const session = await getRequestSession(request);
        const all = await prisma.course_reviews.findMany({
            where: { course_id: courseId, is_public: true, ...(rating === null ? {} : { rating }) },
            orderBy: sort === 'newest' ? [{ created_at: 'desc' }, { id: 'desc' }] : [{ rating: sort === 'highest' ? 'desc' : 'asc' }, { created_at: 'desc' }],
            select: REVIEW_SELECT,
        });
        const userIds = [...new Set(all.map((review) => Number(review.user_id)).filter(Boolean))];
        const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: PUBLIC_USER_SELECT }) : [];
        const userById = new Map(users.map((user) => [String(user.id), user]));
        for (const review of all) review.user = userById.get(String(review.user_id)) || null;
        const mine = session?.uid ? all.find((review) => Number(review.user_id) === Number(session.uid)) : null;
        const visible = mine ? all.filter((review) => Number(review.id) !== Number(mine.id)) : all;
        const page = pageResult.value;
        const pageSize = sizeResult.value;
        const items = visible.slice((page - 1) * pageSize, page * pageSize).map(toItem);
        return NextResponse.json({
            summary: summary(all),
            items,
            page,
            pageSize,
            total: visible.length,
            mine: mine ? toItem(mine) : null,
        });
    } catch (error) {
        console.error('[course-reviews/GET] failed', { name: error?.name, code: error?.code });
        return reviewError(500, 'INTERNAL_ERROR', 'ไม่สามารถโหลดรีวิวได้');
    }
}

export async function POST(request) {
    const { session, response } = await requireSession(request);
    if (response) return codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
    const rate = writeAllowed(session);
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    try {
        const { data, response: bodyResponse } = await readJsonBody(request);
        if (bodyResponse) return bodyResponse.status === 413 ? bodyResponse : reviewError(400, 'INVALID_JSON', 'Invalid JSON body.');
        if (!data || typeof data !== 'object' || Array.isArray(data)) return reviewError(400, 'INVALID_REVIEW', 'Invalid review body.');
        const enrollmentId = parseBodyCourseId(data.enrollmentId, 'enrollmentId');
        if (data.enrollmentId !== undefined && !enrollmentId) return reviewError(400, 'INVALID_COURSE_ID', 'Enrollment id must be an integer.', 'enrollmentId');
        let courseId = parseBodyCourseId(data.courseId, 'courseId');
        if (data.courseId !== undefined && !courseId) return reviewError(400, 'INVALID_COURSE_ID', 'Course id must be an integer.', 'courseId');
        const parsed = parseReviewInput({ ...data, comment: data?.comment ?? data?.reviewText });
        if (parsed.error) return parsed.error;
        const organizationId = await ensureDefaultOrganization();
        const enrollment = await prisma.enrollment.findFirst({
            where: { userId: session.uid, ...(enrollmentId ? { id: enrollmentId } : { courseId }), organization_id: organizationId, status: 'completed' },
            select: { id: true, courseId: true, userId: true },
        });
        if (!enrollment) return reviewError(403, 'NOT_ELIGIBLE', 'คุณต้องเรียนหลักสูตรจนจบก่อนรีวิว');
        courseId = Number(enrollment.courseId);
        try {
            const review = await prisma.course_reviews.create({
                data: { course_id: courseId, user_id: session.uid, enrollment_id: enrollment.id, rating: parsed.value.rating, review_text: parsed.value.comment, is_public: true },
                select: REVIEW_SELECT,
            });
            return NextResponse.json({ review: toItem(review) }, { status: 201 });
        } catch (error) {
            if (error?.code === 'P2002') return reviewError(409, 'ALREADY_REVIEWED', 'คุณรีวิวหลักสูตรนี้แล้ว');
            throw error;
        }
    } catch (error) {
        console.error('[course-reviews/POST] failed', { name: error?.name, code: error?.code });
        return reviewError(500, 'INTERNAL_ERROR', 'ไม่สามารถบันทึกรีวิวได้');
    }
}

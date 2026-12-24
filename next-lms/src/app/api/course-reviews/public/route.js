import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { publicUserName } from '@/lib/server/public-user';
import { getTrustedRequestIp } from '@/lib/request-ip';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

const MAX_REVIEWS = 10_000;
const NO_STORE = { 'Cache-Control': 'no-store' };
const SORTS = new Set(['newest', 'highest', 'lowest']);

function invalid(field) {
    return codedError(400, 'INVALID_QUERY', 'พารามิเตอร์สำหรับค้นหารีวิวไม่ถูกต้อง', field, NO_STORE);
}

function parseFilters(params) {
    for (const field of ['page', 'pageSize', 'courseId', 'rating', 'sort']) {
        if (params.getAll(field).length > 1 || params.get(field) === '') return { error: invalid(field) };
    }
    const page = parsePositiveInt(params.get('page'), { fallback: 1, field: 'page' });
    const pageSize = parsePositiveInt(params.get('pageSize'), { fallback: 12, max: 50, field: 'pageSize' });
    const courseId = parsePositiveInt(params.get('courseId'), { field: 'courseId' });
    const rating = parsePositiveInt(params.get('rating'), { max: 5, field: 'rating' });
    const sort = params.get('sort') ?? 'newest';
    const field = page.error || pageSize.error || courseId.error || rating.error || (!SORTS.has(sort) && 'sort');
    if (field) return { error: invalid(field) };
    return { page: page.value, pageSize: pageSize.value, courseId: courseId.value, rating: rating.value, sort };
}

function reviewWhere(organizationId, { courseId, rating }) {
    return {
        is_public: true,
        rating: rating ?? { gte: 1, lte: 5 },
        ...(courseId === undefined ? {} : { course_id: courseId }),
        enrollments: {
            organization_id: organizationId,
            organization_users: {
                status: 'active',
                users: { status: 'active', deletedAt: null, purgedAt: null },
            },
            courses: {
                deletedAt: null,
                publishStatus: 'published',
                visibility: 'public',
                categories: { isActive: true },
                // Match the catalogue's legacy and authoring visibility rules.
                OR: [
                    { authoringType: null, cohorts: { some: { status: 'open' } } },
                    {
                        authoringType: { not: null },
                        authoringStatus: 'active',
                        authoringVisibility: 'public',
                        cohorts: { some: { AND: [
                            { OR: [{ authoringStatus: 'active' }, { authoringStatus: null }] },
                            { OR: [{ authoringVisibility: 'public' }, { authoringVisibility: null }] },
                        ] } },
                    },
                ],
            },
        },
    };
}

function summarize(rows) {
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const courses = new Set();
    let sum = 0;
    for (const row of rows) {
        distribution[row.rating]++;
        courses.add(String(row.course_id));
        sum += row.rating;
    }
    return { average: rows.length ? Number((sum / rows.length).toFixed(1)) : 0, count: rows.length, distribution, courseCount: courses.size };
}

function orderBy(sort) {
    const newest = [{ created_at: 'desc' }, { id: 'desc' }];
    if (sort === 'newest') return newest;
    return [{ rating: sort === 'highest' ? 'desc' : 'asc' }, ...newest];
}

function toItem(review) {
    const { courses, organization_users: { users } } = review.enrollments;
    return {
        id: Number(review.id),
        rating: review.rating,
        comment: (review.review_text || '').slice(0, 1000),
        createdAt: review.created_at,
        reviewer: {
            name: users.profile?.displayName?.trim() || publicUserName(users),
            // Uploaded images require login. Only the known public static
            // fallback is eligible here; arbitrary stored URLs are private.
            avatarUrl: users.profile?.avatarUrl === '/images/default-avatar.svg' ? '/images/default-avatar.svg' : null,
        },
        course: { id: Number(courses.id), title: courses.title },
    };
}

export async function GET(request) {
    const rate = takeRateLimitToken({ key: `public-course-reviews:${getTrustedRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 120 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ส่งคำขอบ่อยเกินไป กรุณาลองใหม่ภายหลัง', null, { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) });
    const filters = parseFilters(new URL(request.url).searchParams);
    if (filters.error) return filters.error;

    try {
        const organizationId = await ensureDefaultOrganization();
        const where = reviewWhere(organizationId, filters);
        const { page, pageSize, sort } = filters;
        const result = await prisma.$transaction(async (tx) => {
            // Cap the aggregate input and only load personal fields for the
            // requested page. Both reads use one database snapshot.
            const rows = await tx.course_reviews.findMany({ where, take: MAX_REVIEWS + 1, select: { course_id: true, rating: true } });
            if (rows.length > MAX_REVIEWS) return null;
            const summary = summarize(rows);
            const total = summary.count;
            const items = page <= Math.ceil(total / pageSize) ? await tx.course_reviews.findMany({
                where,
                skip: (page - 1) * pageSize,
                take: pageSize,
                orderBy: orderBy(sort),
                select: {
                    id: true, rating: true, review_text: true, created_at: true,
                    enrollments: { select: {
                        courses: { select: { id: true, title: true } },
                        organization_users: { select: { users: { select: {
                            profile: { select: { displayName: true, firstName: true, lastName: true, avatarUrl: true } },
                        } } } },
                    } },
                },
            }) : [];
            return { summary, items: items.map(toItem), page, pageSize, total };
        }, { isolationLevel: 'RepeatableRead', timeout: 5000 });
        if (!result) return codedError(503, 'REVIEW_SCAN_LIMIT', 'รีวิวมีจำนวนมากเกินไป กรุณากรองตามหลักสูตรหรือคะแนน', null, NO_STORE);
        return NextResponse.json(result, { headers: NO_STORE });
    } catch (error) {
        console.error('[course-reviews/public/GET] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ไม่สามารถโหลดรีวิวได้', null, NO_STORE);
    }
}

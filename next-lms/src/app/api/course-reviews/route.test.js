/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findFirst: jest.fn() },
        course_reviews: { findMany: jest.fn(), create: jest.fn() },
        enrollment: { findFirst: jest.fn() },
        user: { findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/auth', () => ({
    getRequestSession: jest.fn(async () => null),
    requireSession: jest.fn(async () => ({ session: null, response: new Response(null, { status: 401 }) })),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));

import prisma from '@/lib/prisma';
import { getRequestSession, requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { GET, POST } from './route';

const request = (url, init = {}) => new Request(`http://localhost${url}`, init);
const course = {
    id: 12, deletedAt: null, publishStatus: 'published', visibility: 'public',
    authoringType: null, categories: { isActive: true }, cohorts: [{ status: 'open' }],
};
const review = (id, userId, rating) => ({
    id, course_id: 12, user_id: userId, enrollment_id: id, rating, review_text: 'ดี',
    is_public: true, created_at: new Date(`2026-01-0${id}T00:00:00Z`), updatedAt: new Date(`2026-01-0${id}T00:00:00Z`),
    user: { id: userId, username: `private-${userId}`, profile: { firstName: userId === 1 ? 'มานี' : '', lastName: '', avatarUrl: null } },
});

beforeEach(() => {
    jest.clearAllMocks();
    prisma.course.findFirst.mockResolvedValue(course);
    prisma.course_reviews.findMany.mockResolvedValue([review(1, 1, 5), review(2, 2, 3), review(3, 3, 4)]);
    prisma.user.findMany.mockResolvedValue([]);
    getRequestSession.mockResolvedValue(null);
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
});

test('public list caps pagination, sorts, summarizes, and excludes mine', async () => {
    getRequestSession.mockResolvedValue({ uid: 1 });
    const response = await GET(request('/api/course-reviews?courseId=12&pageSize=500&sort=highest'));
    expect(response.status).toBe(400);
    const valid = await GET(request('/api/course-reviews?courseId=12&pageSize=2&sort=highest'));
    expect(valid.status).toBe(200);
    const body = await valid.json();
    expect(body).toMatchObject({ page: 1, pageSize: 2, total: 2, mine: expect.objectContaining({ id: 1 }) });
    expect(body.items.map((item) => item.id).sort()).toEqual([2, 3]);
    expect(body.summary).toEqual({ average: 4, count: 3, distribution: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 1 } });
    expect(JSON.stringify(body)).not.toMatch(/email|password|hash|token|username/i);
});

test('non-public courses return coded 404', async () => {
    prisma.course.findFirst.mockResolvedValue({ ...course, visibility: 'private' });
    const response = await GET(request('/api/course-reviews?courseId=12'));
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'NOT_FOUND' } });
});

test.each([0, 6, 2.5])('rejects invalid rating %s', async (rating) => {
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    const response = await POST(request('/api/course-reviews', { method: 'POST', body: JSON.stringify({ courseId: 12, rating, comment: '' }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(400);
});

test('filters public reviews by an exact star rating', async () => {
    const response = await GET(request('/api/course-reviews?courseId=12&rating=5'));
    expect(response.status).toBe(200);
    expect(prisma.course_reviews.findMany.mock.calls[0][0].where).toMatchObject({
        course_id: 12,
        is_public: true,
        rating: 5,
    });
});

test.each(['0', '6', '1.5', 'five'])('rejects invalid rating filters %s', async (rating) => {
    const response = await GET(request(`/api/course-reviews?courseId=12&rating=${rating}`));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'INVALID_RATING_FILTER' } });
});

test('requires completion, validates comment, and maps duplicate', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    prisma.enrollment.findFirst.mockResolvedValue(null);
    let response = await POST(request('/api/course-reviews', { method: 'POST', body: JSON.stringify({ courseId: 12, rating: 5, comment: 'x'.repeat(1001) }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(400);
    response = await POST(request('/api/course-reviews', { method: 'POST', body: JSON.stringify({ courseId: 12, rating: 5, comment: 'ok' }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(403);
    prisma.enrollment.findFirst.mockResolvedValue({ id: 9, courseId: 12, userId: 7 });
    prisma.course_reviews.create.mockRejectedValue({ code: 'P2002' });
    response = await POST(request('/api/course-reviews', { method: 'POST', body: JSON.stringify({ courseId: 12, rating: 5, comment: 'ok' }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(409);
});

test('rate limits writes', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 12 });
    const response = await POST(request('/api/course-reviews', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(429);
});

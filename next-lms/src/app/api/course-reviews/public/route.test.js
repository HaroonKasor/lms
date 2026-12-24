/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { $transaction: jest.fn(), course_reviews: { findMany: jest.fn() } },
}));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 7) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));
jest.mock('@/lib/request-ip', () => ({ getTrustedRequestIp: jest.fn(() => '198.51.100.30') }));

import prisma from '@/lib/prisma';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { GET } from './route';

const findMany = prisma.course_reviews.findMany;
const request = (query = '') => new Request(`http://localhost/api/course-reviews/public${query}`);
const row = (id, rating, courseId, profile) => ({
    id, rating, course_id: courseId, review_text: 'ดี', created_at: new Date('2026-01-01T00:00:00Z'),
    user_id: 99, enrollment_id: 40,
    enrollments: {
        courses: { id: courseId, title: `Course ${courseId}`, coverImagePath: '/private/file' },
        organization_users: { users: { id: 99, username: 'private-user', email: 'private@example.test', passwordHash: 'private', profile } },
    },
});

beforeEach(() => {
    jest.clearAllMocks();
    findMany.mockReset();
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    takeRateLimitToken.mockReturnValue({ allowed: true });
    findMany.mockResolvedValueOnce([{ course_id: 12, rating: 5 }, { course_id: 12, rating: 3 }, { course_id: 13, rating: 5 }]);
    findMany.mockResolvedValueOnce([
        row(8, 5, 12, { displayName: '  มานี  ', firstName: 'ชื่อจริง', lastName: 'ใจดี', avatarUrl: '/images/default-avatar.svg' }),
        row(7, 3, 12, { avatarUrl: '/api/uploads/image?file=private.png' }),
        row(6, 5, 13, { firstName: 'สมชาย', avatarUrl: 'https://external.example.test/private.png' }),
    ]);
});

test('anonymous request uses public eligibility at the database in both reads and exposes only the contract fields', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const data = await response.json();
    expect(data).toEqual({
        summary: { average: 4.3, count: 3, distribution: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 2 }, courseCount: 2 },
        items: [
            { id: 8, rating: 5, comment: 'ดี', createdAt: '2026-01-01T00:00:00.000Z', reviewer: { name: 'มานี', avatarUrl: '/images/default-avatar.svg' }, course: { id: 12, title: 'Course 12' } },
            { id: 7, rating: 3, comment: 'ดี', createdAt: '2026-01-01T00:00:00.000Z', reviewer: { name: 'ผู้เรียน', avatarUrl: null }, course: { id: 12, title: 'Course 12' } },
            { id: 6, rating: 5, comment: 'ดี', createdAt: '2026-01-01T00:00:00.000Z', reviewer: { name: 'สมชาย', avatarUrl: null }, course: { id: 13, title: 'Course 13' } },
        ], page: 1, pageSize: 12, total: 3,
    });
    const [aggregate, details] = findMany.mock.calls.map(([args]) => args);
    expect(aggregate.where).toEqual({
        is_public: true, rating: { gte: 1, lte: 5 },
        enrollments: {
            organization_id: 7,
            organization_users: { status: 'active', users: { status: 'active', deletedAt: null, purgedAt: null } },
            courses: {
                deletedAt: null, publishStatus: 'published', visibility: 'public', categories: { isActive: true },
                OR: [
                    { authoringType: null, cohorts: { some: { status: 'open' } } },
                    { authoringType: { not: null }, authoringStatus: 'active', authoringVisibility: 'public', cohorts: { some: { AND: [
                        { OR: [{ authoringStatus: 'active' }, { authoringStatus: null }] },
                        { OR: [{ authoringVisibility: 'public' }, { authoringVisibility: null }] },
                    ] } } },
                ],
            },
        },
    });
    expect(aggregate).toMatchObject({ take: 10001, select: { course_id: true, rating: true } });
    expect(details).toMatchObject({ where: aggregate.where, skip: 0, take: 12, orderBy: [{ created_at: 'desc' }, { id: 'desc' }] });
    expect(details.select).toEqual({
        id: true, rating: true, review_text: true, created_at: true,
        enrollments: { select: {
            courses: { select: { id: true, title: true } },
            organization_users: { select: { users: { select: { profile: { select: { displayName: true, firstName: true, lastName: true, avatarUrl: true } } } } } },
        } },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead', timeout: 5000 });
});

test.each([['highest', 'desc'], ['lowest', 'asc']])('filters summary and page consistently, with %s stable sorting', async (sort, direction) => {
    findMany.mockReset();
    findMany.mockResolvedValueOnce([{ course_id: 12, rating: 5 }, { course_id: 12, rating: 5 }]);
    findMany.mockResolvedValueOnce([row(8, 5, 12, null)]);
    const response = await GET(request(`?courseId=12&rating=5&sort=${sort}&page=2&pageSize=1`));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.summary).toEqual({ average: 5, count: 2, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 2 }, courseCount: 1 });
    expect(data).toMatchObject({ page: 2, pageSize: 1, total: 2, items: [{ id: 8 }] });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ course_id: 12, rating: 5 });
    expect(findMany.mock.calls[1][0]).toMatchObject({ where: findMany.mock.calls[0][0].where, skip: 1, take: 1, orderBy: [{ rating: direction }, { created_at: 'desc' }, { id: 'desc' }] });
});

test.each([['page=0', 'page'], ['page=1.5', 'page'], ['page=9007199254740992', 'page'], ['pageSize=0', 'pageSize'], ['pageSize=51', 'pageSize'], ['pageSize=', 'pageSize'], ['rating=6', 'rating'], ['rating=-1', 'rating'], ['courseId=0', 'courseId'], ['courseId=1e3', 'courseId'], ['courseId=', 'courseId'], ['sort=popular', 'sort'], ['sort=', 'sort'], ['page=1&page=2', 'page']])('rejects %s before accessing the database', async (query, field) => {
    const response = await GET(request(`?${query}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'INVALID_QUERY', message: 'พารามิเตอร์สำหรับค้นหารีวิวไม่ถูกต้อง', field } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('page past the end returns an empty page with the same total and no detail query', async () => {
    const response = await GET(request('?page=9007199254740991&pageSize=50'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ items: [], total: 3, page: 9007199254740991, pageSize: 50 });
    expect(findMany).toHaveBeenCalledTimes(1);
});

test('an unavailable or unreviewed course produces zero counts and no items', async () => {
    findMany.mockReset();
    findMany.mockResolvedValueOnce([]);
    const response = await GET(request('?courseId=99999'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary: { average: 0, count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, courseCount: 0 }, items: [], page: 1, pageSize: 12, total: 0 });
    expect(findMany).toHaveBeenCalledTimes(1);
});

test('aggregate overflow fails explicitly instead of presenting partial totals', async () => {
    findMany.mockReset();
    findMany.mockResolvedValueOnce(Array(10001).fill({ course_id: 12, rating: 5 }));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'REVIEW_SCAN_LIMIT' } });
    expect(findMany).toHaveBeenCalledTimes(1);
});

test('limits requests per address before accessing the database', async () => {
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
    const response = await GET(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(await response.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(takeRateLimitToken).toHaveBeenCalledWith({ key: 'public-course-reviews:198.51.100.30', windowMs: 600000, maxAttempts: 120 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

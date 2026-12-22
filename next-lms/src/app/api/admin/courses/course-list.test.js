/** @jest-environment node */
// 4b item 7: course list counts, server-side filters and paging (backward compatible).
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { course: { findMany: jest.fn(), count: jest.fn() }, enrollment: { groupBy: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    ...jest.requireActual('@/lib/course-authoring/route-utils'),
    mapAuthoringCourse: jest.fn((course) => ({ id: course.id, title: course.title })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const get = (query = '') => GET(new Request(`http://localhost/api/admin/courses${query}`));

beforeEach(() => {
    jest.clearAllMocks();
    prisma.course.findMany.mockResolvedValue([{ id: 46, title: 'A' }, { id: 47, title: 'B' }]);
    prisma.course.count.mockResolvedValue(12);
    prisma.enrollment.groupBy.mockResolvedValue([
        { courseId: 46, status: 'enrolled', _count: { _all: 3 } },
        { courseId: 46, status: 'completed', _count: { _all: 2 } },
        { courseId: 46, status: 'pending', _count: { _all: 4 } },
        { courseId: 46, status: 'rejected', _count: { _all: 5 } },
    ]);
});

test('without paging params the old shape is kept, with enrollment and learner counts', async () => {
    const body = await (await get()).json();
    expect(body).toEqual({ courses: [{ id: 46, title: 'A', enrollmentCount: 9, learnerCount: 5 }, { id: 47, title: 'B', enrollmentCount: 0, learnerCount: 0 }] });
    expect(prisma.course.findMany.mock.calls[0][0]).not.toHaveProperty('take');
    expect(prisma.course.count).not.toHaveBeenCalled();
});

test('filters, sort and paging reach the query; instructors stay scoped to their courses', async () => {
    requireSession.mockResolvedValueOnce({ session: { uid: 37, role: 'instructor', isAdmin: false }, response: null });
    const body = await (await get('?q=ex%25&status=active&type=exam&category=22&sort=title&page=2&pageSize=10')).json();
    expect(body).toEqual(expect.objectContaining({ page: 2, pageSize: 10, total: 12 }));
    const call = prisma.course.findMany.mock.calls[0][0];
    expect(call.where).toEqual(expect.objectContaining({ organization_id: 8, createdById: 37, authoringStatus: 'active', authoringType: 'EXAM', categoryId: 22 }));
    expect(JSON.stringify(call.where.OR)).toContain('ex\\\\%');
    expect(call.orderBy).toEqual([{ title: 'asc' }, { id: 'asc' }]);
    expect(call.skip).toBe(10);
    expect(call.take).toBe(10);
});

test.each(['?status=draft', '?type=video', '?category=abc', '?sort=price', `?q=${'x'.repeat(101)}`])('invalid filter %s → 400 INVALID_QUERY', async (query) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_QUERY');
});

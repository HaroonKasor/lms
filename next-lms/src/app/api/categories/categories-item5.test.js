/** @jest-environment node */
// 4b item 5: categories — partial PUT, Thai codes, coded errors, courseCount, reorder.
jest.mock('@/lib/prisma', () => {
    const db = {
        category: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), count: jest.fn() },
        course: { count: jest.fn(), groupBy: jest.fn() },
        $queryRaw: jest.fn(),
        $executeRaw: jest.fn(async () => 1),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { DELETE, GET, POST, PUT } from './route';
import { PUT as REORDER } from './reorder/route';

const json = (method, body, url = 'http://localhost/api/categories') => new Request(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const rawSql = (call) => call[0].join('?');

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.course.count.mockResolvedValue(0);
    prisma.category.count.mockResolvedValue(0);
});

test('GET returns sortOrder order, description and courseCount', async () => {
    prisma.category.findMany.mockResolvedValue([{ id: 1, name: 'B', code: 'B', isActive: true }, { id: 2, name: 'A', code: 'A', isActive: true }]);
    prisma.$queryRaw.mockResolvedValue([{ id: 1, description: 'บี', sortOrder: 2 }, { id: 2, description: null, sortOrder: 1 }]);
    prisma.course.groupBy.mockResolvedValue([{ categoryId: 1, _count: { _all: 3 } }]);
    const body = await (await GET(new Request('http://localhost/api/categories'))).json();
    expect(body.map((c) => [c.id, c.sortOrder, c.courseCount, c.description])).toEqual([[2, 1, 0, ''], [1, 2, 3, 'บี']]);
});

test('POST with a Thai name generates a unique CAT- code and a slug', async () => {
    // Code/slug uniqueness lookups find nothing; the final read finds the new row.
    prisma.category.findFirst.mockImplementation(async ({ where }) => (where.id === 9 ? { id: 9, name: 'หมวดใหม่', code: 'CAT-ABCDEF', isActive: true } : null));
    prisma.$queryRaw.mockResolvedValueOnce([{ m: 5 }]);
    prisma.category.create.mockResolvedValue({ id: 9 });
    const response = await POST(json('POST', { name: 'หมวดใหม่' }));
    expect(response.status).toBe(201);
    const data = prisma.category.create.mock.calls[0][0].data;
    expect(data.code).toMatch(/^CAT-[0-9A-F]{6}$/);
    expect(data.slug).toMatch(/^category-[0-9a-f]{6}$/);
    expect(prisma.$executeRaw.mock.calls.some((call) => rawSql(call).includes('sort_order') && call.includes(6))).toBe(true);
});

test('PUT is partial: only the fields sent are written', async () => {
    prisma.category.findFirst.mockResolvedValue({ id: 9, name: 'เดิม', code: 'OLD', isActive: true });
    await PUT(json('PUT', { sortOrder: 3 }, 'http://localhost/api/categories?id=9'));
    expect(prisma.category.update).not.toHaveBeenCalled();
    expect(prisma.$executeRaw.mock.calls.map(rawSql).join(' ')).not.toContain('description');
    expect(prisma.$executeRaw.mock.calls.some((call) => rawSql(call).includes('sort_order'))).toBe(true);
    await PUT(json('PUT', { name: 'ใหม่' }, 'http://localhost/api/categories?id=9'));
    expect(prisma.category.update.mock.calls[0][0].data).toEqual({ name: 'ใหม่' });
});

test.each([
    [{ categoryName: '' }, 400, 'INVALID_NAME'],
    [{ code: 'bad code!' }, 400, 'INVALID_CODE'],
    [{ isActive: 'yes' }, 400, 'INVALID_ACTIVE'],
    [{ sortOrder: -1 }, 400, 'INVALID_SORT_ORDER'],
])('PUT %j → %s %s', async (body, status, code) => {
    prisma.category.findFirst.mockResolvedValue({ id: 9 });
    const response = await PUT(json('PUT', body, 'http://localhost/api/categories?id=9'));
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
});

test('DELETE is refused with coded errors while in use or with children', async () => {
    prisma.category.findFirst.mockResolvedValue({ id: 9 });
    prisma.course.count.mockResolvedValue(2);
    let response = await DELETE(new Request('http://localhost/api/categories?id=9', { method: 'DELETE' }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('CATEGORY_IN_USE');
    prisma.course.count.mockResolvedValue(0);
    prisma.category.count.mockResolvedValue(1);
    response = await DELETE(new Request('http://localhost/api/categories?id=9', { method: 'DELETE' }));
    expect((await response.json()).error.code).toBe('CATEGORY_HAS_CHILDREN');
    expect(prisma.category.delete).not.toHaveBeenCalled();
});

test('reorder sets 1..n for the organization’s categories; foreign or duplicate ids are refused', async () => {
    prisma.category.count.mockResolvedValue(3);
    expect((await REORDER(json('PUT', { ids: [3, 1, 2] }))).status).toBe(200);
    const orders = prisma.$executeRaw.mock.calls.map((call) => [call[2], call[1]]);
    expect(orders).toEqual([[3, 1], [1, 2], [2, 3]]);
    prisma.category.count.mockResolvedValue(2);
    expect((await REORDER(json('PUT', { ids: [3, 1, 99] }))).status).toBe(404);
    expect((await REORDER(json('PUT', { ids: [1, 1] }))).status).toBe(400);
});

test('QA round 3 N3: instructors may read categories but not create, edit, delete or reorder them', async () => {
    const { requireSession } = jest.requireMock('@/lib/server/auth');
    const instructor = { uid: 37, role: 'instructor', isAdmin: false };
    requireSession.mockImplementation(async (_request, options = {}) => (options.requireAdmin && !(options.allowInstructor && instructor.role === 'instructor')
        ? { session: null, response: new Response(null, { status: 403 }) }
        : { session: instructor, response: null }));
    prisma.category.findMany.mockResolvedValue([]);
    prisma.course.groupBy.mockResolvedValue([]);
    expect((await GET(new Request('http://localhost/api/categories'))).status).toBe(200);
    expect((await POST(json('POST', { name: 'x' }))).status).toBe(403);
    expect((await PUT(json('PUT', { name: 'x' }, 'http://localhost/api/categories?id=9'))).status).toBe(403);
    expect((await DELETE(new Request('http://localhost/api/categories?id=9', { method: 'DELETE' }))).status).toBe(403);
    expect((await REORDER(json('PUT', { ids: [1] }))).status).toBe(403);
    expect(prisma.category.create).not.toHaveBeenCalled();
});

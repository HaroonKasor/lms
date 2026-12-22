/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        learnerNote: {
            findMany: jest.fn(),
            count: jest.fn(),
            create: jest.fn(),
            findFirst: jest.fn(),
            update: jest.fn(),
        },
        enrollment: { findFirst: jest.fn() },
        section: { findFirst: jest.fn() },
        mediaCourseItem: { findFirst: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { clearRateLimitKey } from '@/lib/server/rate-limit';
import { DELETE } from './[id]/route';
import { GET, POST } from './route';
import { PATCH } from './[id]/route';

const session = { uid: 7, role: 'learner' };
const note = {
    id: 1n,
    courseId: 10n,
    sectionId: 20n,
    mediaItemId: null,
    positionSeconds: 30,
    body: 'โน้ตของฉัน',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    course: { title: 'หลักสูตรไทย' },
    section: { title: 'บทเรียนแรก' },
};

function request(url, method = 'GET', body) {
    return new Request(`http://localhost${url}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    clearRateLimitKey('notes:7');
    requireSession.mockResolvedValue({ session, response: null });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 99n });
    prisma.section.findFirst.mockResolvedValue({ id: 20n });
    prisma.mediaCourseItem.findFirst.mockResolvedValue({ id: 30n });
    prisma.learnerNote.create.mockResolvedValue(note);
    prisma.learnerNote.findFirst.mockResolvedValue(note);
    prisma.learnerNote.update.mockResolvedValue(note);
});

test.each([
    ['GET', () => GET(request('/api/notes'))],
    ['POST', () => POST(request('/api/notes', 'POST', { courseId: 10, body: 'x' }))],
    ['PATCH', () => PATCH(request('/api/notes/1', 'PATCH', { body: 'x' }), { params: Promise.resolve({ id: '1' }) })],
    ['DELETE', () => DELETE(request('/api/notes/1', 'DELETE'), { params: Promise.resolve({ id: '1' }) })],
])('requires a session for %s', async (_method, call) => {
    requireSession.mockResolvedValue({ session: null, response: {} });
    expect((await call()).status).toBe(401);
});

test('creates an enrolled note', async () => {
    const response = await POST(request('/api/notes', 'POST', {
        courseId: 10,
        sectionId: 20,
        positionSeconds: 30,
        body: '  โน้ตของฉัน  ',
    }));
    expect(response.status).toBe(201);
    expect((await response.json()).item.body).toBe('โน้ตของฉัน');
});

test('rejects a learner without enrolment and a foreign section', async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce(null);
    expect((await POST(request('/api/notes', 'POST', { courseId: 10, body: 'x' }))).status).toBe(403);
    prisma.enrollment.findFirst.mockResolvedValue({ id: 99n });
    prisma.section.findFirst.mockResolvedValue(null);
    const body = await (await POST(request('/api/notes', 'POST', { courseId: 10, sectionId: 21, body: 'x' }))).json();
    expect(body.error.code).toBe('INVALID_SECTION');
});

test.each([
    ['', 'INVALID_BODY'],
    ['   ', 'INVALID_BODY'],
    ['x'.repeat(5001), 'INVALID_BODY'],
    [-1, 'INVALID_POSITION'],
    [1.5, 'INVALID_POSITION'],
    [86401, 'INVALID_POSITION'],
])('validates body and position (%s)', async (value, code) => {
    const payload = code === 'INVALID_BODY' ? { courseId: 10, body: value } : { courseId: 10, body: 'x', positionSeconds: value };
    const response = await POST(request('/api/notes', 'POST', payload));
    expect((await response.json()).error.code).toBe(code);
});

test('lists only own non-deleted notes with groups and filters', async () => {
    prisma.learnerNote.findMany
        .mockResolvedValueOnce([note])
        .mockResolvedValueOnce([{ courseId: 10n, course: { title: 'หลักสูตรไทย' } }]);
    prisma.learnerNote.count.mockResolvedValue(1);
    const response = await GET(request('/api/notes?courseId=10&q=โน้ต&page=1&pageSize=20'));
    const body = await response.json();
    expect(body.items).toHaveLength(1);
    expect(body.groups[0].count).toBe(1);
    expect(prisma.learnerNote.findMany.mock.calls[0][0].where.userId).toBe(7n);
    expect(prisma.learnerNote.findMany.mock.calls[0][0].where.deletedAt).toBeNull();
});

test('treats LIKE wildcard query characters literally', async () => {
    prisma.learnerNote.findMany
        .mockResolvedValueOnce([note])
        .mockResolvedValueOnce([]);
    prisma.learnerNote.count.mockResolvedValue(1);
    const response = await GET(request('/api/notes?q=%%'));
    expect((await response.json()).items).toHaveLength(0);
});

test('rejects page size above 50 and hides sensitive keys', async () => {
    const response = await GET(request('/api/notes?pageSize=51'));
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).not.toMatch(/password|hash|token|secret|email/i);
});

test('updates own note and hides foreign notes', async () => {
    expect((await PATCH(request('/api/notes/1', 'PATCH', { body: 'แก้ไข' }), { params: Promise.resolve({ id: '1' }) })).status).toBe(200);
    prisma.learnerNote.findFirst.mockResolvedValue(null);
    expect((await PATCH(request('/api/notes/2', 'PATCH', { body: 'x' }), { params: Promise.resolve({ id: '2' }) })).status).toBe(404);
});

test('soft deletes once and then returns not found', async () => {
    expect((await DELETE(request('/api/notes/1', 'DELETE'), { params: Promise.resolve({ id: '1' }) })).status).toBe(204);
    prisma.learnerNote.findFirst.mockResolvedValue(null);
    expect((await DELETE(request('/api/notes/1', 'DELETE'), { params: Promise.resolve({ id: '1' }) })).status).toBe(404);
});

test('rate limits writes after 60 requests per user per minute', async () => {
    for (let index = 0; index < 60; index += 1) {
        expect((await POST(request('/api/notes', 'POST', { courseId: 10, body: 'x' }))).status).toBe(201);
    }
    expect((await POST(request('/api/notes', 'POST', { courseId: 10, body: 'x' }))).status).toBe(429);
});

/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { course_reviews: { findFirst: jest.fn(), update: jest.fn(), delete: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7 }, response: null })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { PATCH, DELETE } from './route';

const ctx = { params: Promise.resolve({ id: '4' }) };
const request = (body) => new Request('http://localhost/api/course-reviews/4', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.course_reviews.findFirst.mockResolvedValue({ id: 4, user_id: 7 });
    prisma.course_reviews.update.mockResolvedValue({ updatedAt: new Date('2026-01-02T00:00:00Z') });
});

test('edits own review and returns updatedAt', async () => {
    const response = await PATCH(request({ rating: 4, comment: 'ปรับปรุง' }), ctx);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updatedAt: '2026-01-02T00:00:00.000Z' });
});

test('rejects string ratings', async () => {
    const response = await PATCH(request({ rating: '5' }), ctx);
    expect(response.status).toBe(400);
    expect((await response.json()).error.field).toBe('rating');
});

test('cannot edit or delete another review', async () => {
    prisma.course_reviews.findFirst.mockResolvedValue(null);
    expect((await PATCH(request({ rating: 4 }), ctx)).status).toBe(404);
    expect((await DELETE(new Request('http://localhost/api/course-reviews/4', { method: 'DELETE' }), ctx)).status).toBe(404);
});

test('deletes own review with 204', async () => {
    const response = await DELETE(new Request('http://localhost/api/course-reviews/4', { method: 'DELETE' }), ctx);
    expect(response.status).toBe(204);
    expect(prisma.course_reviews.delete).toHaveBeenCalledWith({ where: { id: 4 } });
});

test('no session is unauthorized', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await PATCH(request({ rating: 4 }), ctx)).status).toBe(401);
});

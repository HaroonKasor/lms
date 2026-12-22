/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '198.51.100.2') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn(async (request) => ({ data: await request.json() })) }));
jest.mock('@/lib/server/public-catalogue', () => ({
    listPublicCourses: jest.fn(),
    listPublicPaths: jest.fn(),
    toCourseCard: jest.fn(),
}));
jest.mock('@/lib/server/course-finder', () => ({ findCoursesWithProvider: jest.fn() }));

import { listPublicCourses } from '@/lib/server/public-catalogue';
import { POST } from './route';

test('database failures return coded internal errors', async () => {
    listPublicCourses.mockRejectedValue(new Error('raw database internals'));
    const response = await POST(new Request('http://localhost/api/course-finder', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'excel' }),
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'ไม่สามารถโหลดข้อมูลหลักสูตรได้' },
    });
});

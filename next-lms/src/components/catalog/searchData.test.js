/** @jest-environment node */
const incoming = new Map([['x-forwarded-for', '203.0.113.9'], ['cookie', 'lms_session=secret']]);
jest.mock('next/headers', () => ({ headers: async () => ({ get: (k) => incoming.get(k) ?? null }) }));
jest.mock('@/app/api/search/route', () => ({ GET: jest.fn() }));
jest.mock('@/app/api/paths/route', () => ({ GET: jest.fn() }));
jest.mock('@/lib/server/public-catalogue', () => ({ listPublicCourses: jest.fn(), toCourseCard: (x) => x }));

import { GET as searchRoute } from '@/app/api/search/route';
import { GET as pathsRoute } from '@/app/api/paths/route';
import { listPublicCourses } from '@/lib/server/public-catalogue';
import { loadSearch, searchErrorFrom, toPathCard } from './searchData';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
    searchRoute.mockReset();
    pathsRoute.mockReset();
    listPublicCourses.mockReset();
    listPublicCourses.mockResolvedValue([]);
});

describe('loadSearch', () => {
    it('does not call the API without a usable query', async () => {
        expect(await loadSearch({ q: '', type: 'all' })).toEqual({ kind: 'prompt' });
        expect(await loadSearch({ q: 'a', type: 'all' })).toEqual({ kind: 'short' });
        expect(searchRoute).not.toHaveBeenCalled();
    });

    it('calls GET /api/search with the visitor IP only (no cookies) and joins path course counts', async () => {
        searchRoute.mockResolvedValue(json(200, {
            q: 'excel', type: 'all', counts: { courses: 1, paths: 1, instructors: 0 },
            courses: [{ id: 1, title: 'Excel' }], paths: [{ id: 5, title: 'เส้นทาง', description: 'd', level: 'beginner', coverUrl: null }], instructors: [],
        }));
        pathsRoute.mockResolvedValue(json(200, [{ id: 5, outcomeLine: 'ทำรายงานเป็น', courses: [{ id: 1 }, { id: 2 }] }]));
        const result = await loadSearch({ q: 'excel', type: 'all' });
        const request = searchRoute.mock.calls[0][0];
        expect(new URL(request.url).search).toBe('?q=excel&type=all');
        expect(request.headers.get('x-forwarded-for')).toBe('203.0.113.9');
        expect(request.headers.get('cookie')).toBeNull();
        expect(result.kind).toBe('results');
        expect(result.data.total).toBe(2);
        expect(result.data.paths).toEqual([{ id: 5, title: 'เส้นทาง', summary: 'ทำรายงานเป็น', level: 'beginner', courseCount: 2 }]);
    });

    it('turns API errors into Thai messages', async () => {
        searchRoute.mockResolvedValue(json(429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }));
        expect(await loadSearch({ q: 'excel', type: 'all' })).toEqual({ kind: 'error', error: { code: 'RATE_LIMITED', message: 'ค้นหาบ่อยเกินไป รอสักครู่แล้วลองใหม่' } });
        searchRoute.mockResolvedValue(json(400, { error: { code: 'INVALID_QUERY', message: 'Search query or type is invalid.', field: 'q' } }));
        expect((await loadSearch({ q: 'excel', type: 'all' })).error.message).toMatch(/คำค้นหาไม่ถูกต้อง/);
        searchRoute.mockRejectedValue(new Error('db down'));
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        expect((await loadSearch({ q: 'excel', type: 'all' })).error.code).toBe('INTERNAL_ERROR');
        spy.mockRestore();
    });

    it('lists every public instructor once for /search?type=instructors', async () => {
        const user = (id, firstName) => ({ organization_users: { users: { id, username: `u${id}`, profile: { firstName, lastName: '', avatarUrl: null, headline: null } } } });
        listPublicCourses.mockResolvedValue([{ course_instructors: [user(2, 'ข'), user(1, 'ก')] }, { course_instructors: [user(1, 'ก')] }]);
        const result = await loadSearch({ q: '', type: 'instructors' });
        expect(result.kind).toBe('instructors');
        expect(result.items.map((x) => x.name)).toEqual(['ก', 'ข']);
        expect(JSON.stringify(result)).not.toMatch(/username|u1/);
    });
});

describe('helpers', () => {
    it('toPathCard never leaves courseCount undefined', () => {
        expect(toPathCard({ id: 1, title: 't', description: 'd', level: 'all' }, undefined).courseCount).toBe(0);
    });

    it('searchErrorFrom falls back to Thai text for generic codes', () => {
        expect(searchErrorFrom(500, null).message).toMatch(/ระบบขัดข้อง/);
    });
});

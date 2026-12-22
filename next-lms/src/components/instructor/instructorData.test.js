/** @jest-environment node */
jest.mock('@/app/api/instructors/[id]/route', () => ({ GET: jest.fn() }));
jest.mock('@/components/catalog/catalogData', () => ({ getPublicCards: jest.fn(async () => []) }));

import { GET as instructorRoute } from '@/app/api/instructors/[id]/route';
import { loadInstructor, toProfile } from './instructorData';

const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const BODY = { id: 4, name: 'อาจารย์ สาธิต', avatar: null, bio: 'สอน Excel', expertise: ['Excel', 'Sheets'], headline: 'วิทยากร', courses: [{ id: 12, title: 'Excel', level: 'beginner', estimatedMinutes: 90 }], courseCount: 1, learnerCount: 2860 };

beforeEach(() => instructorRoute.mockReset());

describe('loadInstructor', () => {
    it.each(['abc', '0', '-3', '4.2', '12345678901', '', '4%20'])('bad id %p is not found without calling the API', async (id) => {
        expect(await loadInstructor(id)).toEqual({ notFound: true });
        expect(instructorRoute).not.toHaveBeenCalled();
    });

    it('404 (not a public instructor) and 400 are not found', async () => {
        instructorRoute.mockResolvedValueOnce(json(404, { error: 'Instructor not found' }));
        expect(await loadInstructor('41')).toEqual({ notFound: true });
        instructorRoute.mockResolvedValueOnce(json(400, { error: 'Invalid instructor id' }));
        expect(await loadInstructor('42')).toEqual({ notFound: true });
    });

    it('a failing API is an error, not a not-found', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        instructorRoute.mockRejectedValueOnce(new Error('db down'));
        expect(await loadInstructor('43')).toEqual({ error: { code: 'INTERNAL_ERROR' } });
        spy.mockRestore();
    });

    it('maps the profile and keeps only safe avatar URLs', async () => {
        instructorRoute.mockResolvedValueOnce(json(200, BODY));
        const { data } = await loadInstructor('44');
        expect(data).toMatchObject({ id: 4, name: 'อาจารย์ สาธิต', courseCount: 1, learnerCount: 2860, expertise: ['Excel', 'Sheets'] });
        expect(data.courses[0]).toMatchObject({ id: 12, title: 'Excel', estimatedMinutes: 90 });
        expect(toProfile({ ...BODY, avatar: 'javascript:alert(1)' }, []).avatar).toBeNull();
        expect(toProfile({ ...BODY, avatar: '//evil.example/x.png' }, []).avatar).toBeNull();
        expect(toProfile({ ...BODY, avatar: '/uploads/a.png' }, []).avatar).toBe('/uploads/a.png');
    });
});


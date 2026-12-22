/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user_learning_paths: { findUnique: jest.fn() }, enrollment: { findMany: jest.fn() } } }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/app/api/paths/route', () => ({ GET: jest.fn() }));
jest.mock('@/app/api/paths/[id]/route', () => ({ GET: jest.fn() }));
jest.mock('@/components/catalog/catalogData', () => ({ getPublicCards: jest.fn() }));

import prisma from '@/lib/prisma';
import { GET as pathsRoute } from '@/app/api/paths/route';
import { GET as pathRoute } from '@/app/api/paths/[id]/route';
import { getPublicCards } from '@/components/catalog/catalogData';
import { filterByCategory, loadPathDetail, loadPathList, pathCategories, pathCategory, pathProgress, summarizePath } from './pathsData';

const office = { id: 3, name: 'ทักษะสำนักงาน', slug: 'office' };
const law = { id: 4, name: 'กฎหมาย', slug: 'law' };
const CARDS = [
    { id: 1, title: 'Excel', level: 'beginner', category: office, coverUrl: '/a.png', estimatedMinutes: 60, enrollmentCount: 5 },
    { id: 2, title: 'Sheets', level: 'beginner', category: office, coverUrl: null, estimatedMinutes: 45, enrollmentCount: 0 },
    { id: 3, title: 'PDPA', level: 'beginner', category: law, coverUrl: null, estimatedMinutes: 70, enrollmentCount: 7 },
];
const byId = new Map(CARDS.map((c) => [c.id, c]));
const API_PATH = { id: 7, title: 'เส้นทาง', description: 'd', level: 'beginner', audience: 'พนักงานใหม่', hasCertificate: true, outcomeLine: 'ทำงานได้', courses: [{ id: 1 }, { id: 3, isRequired: false }, { id: 2 }] };
const json = (status, body) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
    jest.clearAllMocks();
    getPublicCards.mockResolvedValue(CARDS);
});

describe('summarizePath', () => {
    it('joins course cards, sums minutes and picks the majority category', () => {
        const path = summarizePath(API_PATH, byId);
        expect(path).toMatchObject({ id: 7, courseCount: 3, estimatedMinutes: 175, summary: 'สำหรับพนักงานใหม่', category: { id: 3, name: 'ทักษะสำนักงาน' }, hasCertificate: true });
        expect(path.courses.map((c) => [c.id, c.isRequired])).toEqual([[1, true], [3, false], [2, true]]);
    });

    it('survives a path with no public courses', () => {
        const path = summarizePath({ ...API_PATH, courses: [] }, byId);
        expect(path).toMatchObject({ courseCount: 0, estimatedMinutes: null, category: null });
    });

    it('category ties go to the earliest course; chips list each category once per path', () => {
        expect(pathCategory([{ category: law }, { category: office }])).toEqual({ id: 4, name: 'กฎหมาย' });
        const paths = [summarizePath(API_PATH, byId), summarizePath({ ...API_PATH, id: 8, courses: [{ id: 3 }] }, byId)];
        expect(pathCategories(paths)).toEqual([
            { id: '4', name: 'กฎหมาย', count: 2 },
            { id: '3', name: 'ทักษะสำนักงาน', count: 1 },
        ]);
        expect(filterByCategory(paths, '3').map((p) => p.id)).toEqual([7]);
        expect(filterByCategory(paths, '').length).toBe(2);
    });
});

describe('loadPathList', () => {
    it('ignores an unknown category and reports errors without details', async () => {
        pathsRoute.mockImplementation(async () => json(200, [API_PATH]));
        const ok = await loadPathList('999');
        expect(ok.data.selected).toBe('');
        expect(ok.data.paths).toHaveLength(1);
        const picked = await loadPathList('4');
        expect(picked.data.selected).toBe('4');

        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        pathsRoute.mockRejectedValue(new Error('db password=secret'));
        expect(await loadPathList('')).toEqual({ error: { code: 'INTERNAL_ERROR' } });
        expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret/);
        spy.mockRestore();
    });
});

describe('loadPathDetail', () => {
    it.each(['abc', '0', '-1', '1.5', '12345678901', '1%3Cx', '', undefined])('bad id %p is not found without calling the API', async (id) => {
        expect(await loadPathDetail(id, null)).toEqual({ notFound: true });
        expect(pathRoute).not.toHaveBeenCalled();
    });

    it('an unpublished or unknown path is not found', async () => {
        pathRoute.mockResolvedValue(json(404, { error: 'Path not found' }));
        expect(await loadPathDetail('71', null)).toEqual({ notFound: true });
    });

    it('signed in: reads only that learner\'s path row and enrolments', async () => {
        pathRoute.mockImplementation(async () => json(200, API_PATH));
        prisma.user_learning_paths.findUnique.mockResolvedValue({ status: 'in_progress' });
        prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n, status: 'completed' }, { courseId: 3n, status: 'in_progress' }]);
        const result = await loadPathDetail('72', { id: 42 });
        expect(prisma.user_learning_paths.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id_learning_path_id: { user_id: 42, learning_path_id: 7 } } }));
        expect(prisma.enrollment.findMany.mock.calls[0][0].where).toEqual({ userId: 42, organization_id: 1, courseId: { in: [1, 3, 2] } });
        expect(result.data.progress).toEqual({ enrolled: true, done: 1, total: 3, nextCourseId: 3, startedAny: true, completedIds: [1] });
    });

    it('anonymous: no progress query', async () => {
        pathRoute.mockImplementation(async () => json(200, API_PATH));
        const result = await loadPathDetail('73', null);
        expect(result.data.progress).toBeNull();
        expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    });
});

describe('pathProgress', () => {
    const courses = [{ id: 1 }, { id: 2 }];
    it('not enrolled, enrolled, finished', () => {
        expect(pathProgress(courses, null, [])).toMatchObject({ enrolled: false, done: 0, nextCourseId: 1, startedAny: false });
        expect(pathProgress(courses, { status: 'in_progress' }, [{ courseId: 1, status: 'enrolled' }])).toMatchObject({ enrolled: true, done: 0, nextCourseId: 1, startedAny: false });
        expect(pathProgress(courses, { status: 'completed' }, [{ courseId: 1, status: 'completed' }, { courseId: 2, status: 'completed' }])).toMatchObject({ done: 2, total: 2, nextCourseId: null });
    });
});

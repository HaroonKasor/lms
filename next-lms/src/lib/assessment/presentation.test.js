/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        learning_paths: { findFirst: jest.fn() },
        course: { findMany: jest.fn() },
    },
}));

import prisma from '@/lib/prisma';
import { loadRecommendationResources, presentPublicAssessment } from './presentation';

test('public presentation never contains option points', () => {
    const value = presentPublicAssessment({
        id: 1,
        slug: 'office',
        title: 'Office',
        description: null,
        estimatedMinutes: 5,
        skills: [{ id: 2, name: 'Excel', sortOrder: 0 }],
        questions: [{
            id: 3,
            skillId: 2,
            text: 'Question',
            type: 'SINGLE_CHOICE',
            sortOrder: 0,
            options: [{ id: 4, text: 'Choice', points: 3, sortOrder: 0 }],
        }],
    });
    expect(JSON.stringify(value)).not.toContain('points');
});

test('missing recommendation falls back to a published beginner path', async () => {
    prisma.learning_paths.findFirst.mockResolvedValue({
        id: 20,
        title: 'Starter path',
        description: null,
        level: 'beginner',
        outcome_line: null,
        cover_path: null,
    });
    const result = await loadRecommendationResources(null);
    expect(prisma.learning_paths.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { status: 'published', level: 'beginner' },
    }));
    expect(result.path.id).toBe(20);
    expect(result.courses).toEqual([]);
});

test('a recommendation without a usable path still falls back to the beginner path', async () => {
    prisma.learning_paths.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
            id: 20, title: 'Starter path', description: null, level: 'beginner',
            outcome_line: null, cover_path: null,
        });
    const result = await loadRecommendationResources({ learningPathId: 999, courseIds: [] });
    expect(result.path).toMatchObject({ id: 20, level: 'beginner' });
    expect(prisma.learning_paths.findFirst).toHaveBeenLastCalledWith({
        where: { status: 'published', level: 'beginner' }, orderBy: { id: 'asc' },
    });
});

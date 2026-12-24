/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { assessmentResult: { create: jest.fn() } },
}));
jest.mock('@/lib/assessment/repository', () => ({ findAssessmentBySlug: jest.fn() }));
jest.mock('@/lib/assessment/presentation', () => ({
    loadRecommendationResources: jest.fn(),
    presentPublicAssessment: jest.fn((value) => value),
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(), requireSession: jest.fn() }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));

import prisma from '@/lib/prisma';
import { loadRecommendationResources, presentPublicAssessment } from '@/lib/assessment/presentation';
import { findAssessmentBySlug } from '@/lib/assessment/repository';
import { getRequestIp, requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import { GET as publicGet } from './[slug]/route';
import { POST as scorePost } from './[slug]/score/route';
import { POST as resultPost } from './[slug]/results/route';

const assessment = {
    id: 1,
    slug: 'office',
    skills: [{ id: 1, name: 'Excel', sortOrder: 0 }],
    questions: [{
        id: 10,
        skillId: 1,
        isActive: true,
        options: [{ id: 100, text: 'Correct', points: 3 }, { id: 101, text: 'Other', points: 0 }],
    }],
    levelRules: [{ skillId: 1, level: 'beginner', minPercent: 0 }],
    recommendations: [],
};
const context = { params: Promise.resolve({ slug: 'office' }) };
const request = new Request('http://test/api/assessments/office/score', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
});

beforeEach(() => {
    jest.clearAllMocks();
    findAssessmentBySlug.mockResolvedValue(assessment);
    getRequestIp.mockReturnValue('127.0.0.1');
    takeRateLimitToken.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
    readJsonBody.mockResolvedValue({ data: { answers: [{ questionId: 10, optionId: 100 }] }, response: null });
    loadRecommendationResources.mockResolvedValue({
        path: { id: 2, title: 'Starter' },
        courses: [],
        recommendedPathId: 2,
        recommendedCourseIds: [],
    });
});

test('public GET has no option points', async () => {
    presentPublicAssessment.mockImplementationOnce((value) => ({
        ...value,
        questions: value.questions.map((question) => ({
            ...question,
            options: question.options.map(({ points, ...option }) => option),
        })),
    }));
    const response = await publicGet(request, context);
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain('points');
});

test('score persists nothing', async () => {
    const response = await scorePost(request, context);
    expect(response.status).toBe(200);
    expect(prisma.assessmentResult.create).not.toHaveBeenCalled();
});

test('score returns rate limit response', async () => {
    takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 23 });
    const response = await scorePost(request, context);
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('23');
});

test('result save requires a session', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await resultPost(request, context)).status).toBe(401);
});

test('result save re-scores and ignores client supplied scores', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    readJsonBody.mockResolvedValue({
        data: { answers: [{ questionId: 10, optionId: 100 }], skillScores: [{ percent: 0 }] },
        response: null,
    });
    prisma.assessmentResult.create.mockResolvedValue({
        id: 8,
        assessmentId: 1,
        skillScores: [{ skillId: 1, percent: 100, level: 'beginner' }],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const response = await resultPost(request, context);
    expect(response.status).toBe(201);
    expect(prisma.assessmentResult.create.mock.calls[0][0].data.skillScores[0].percent).toBe(100);
});

test('score only allocates a bucket after finding a published assessment', async () => {
    findAssessmentBySlug.mockResolvedValueOnce(null);
    expect((await scorePost(request, { params: Promise.resolve({ slug: 'unknown' }) })).status).toBe(404);
    expect(takeRateLimitToken).not.toHaveBeenCalled();
    expect((await scorePost(request, { params: Promise.resolve({ slug: 'OFFICE' }) })).status).toBe(200);
    expect(takeRateLimitToken).toHaveBeenCalledWith(expect.objectContaining({ key: 'assessment-score:office:127.0.0.1' }));
});

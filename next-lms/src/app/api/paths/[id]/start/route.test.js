/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { learning_paths: { findFirst: jest.fn() }, user_learning_paths: { upsert: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/server/public-catalogue', () => ({
    isPublicCourse: jest.fn(), PUBLIC_VISIBILITY_SELECT: {},
}));
jest.mock('@/lib/design-gaps/enrollment-service', () => ({ enrollInRound: jest.fn() }));
jest.mock('@/lib/course-authoring/service', () => ({ enrollInAuthoringRound: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { isPublicCourse } from '@/lib/server/public-catalogue';
import { enrollInRound } from '@/lib/design-gaps/enrollment-service';
import { enrollInAuthoringRound } from '@/lib/course-authoring/service';
import { POST } from './route';

const context = { params: Promise.resolve({ id: '5' }) };
const request = new Request('http://localhost/api/paths/5/start', { method: 'POST' });
const pathWith = (course) => ({ id: 5, learning_path_courses: [{ course_id: course.id, courses: course }] });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    readJsonBody.mockResolvedValue({ data: { allCourses: true } });
    ensureDefaultOrganization.mockResolvedValue(1);
    isPublicCourse.mockReturnValue(true);
    prisma.user_learning_paths.upsert.mockResolvedValue({ id: 5, status: 'in_progress', user_id: 7 });
});

test('refuses a non-public path course before any enrollment write', async () => {
    prisma.learning_paths.findFirst.mockResolvedValue(pathWith({ id: 8, cohorts: [] }));
    isPublicCourse.mockReturnValue(false);
    const response = await POST(request, context);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'COURSE_NOT_PUBLIC' } });
    expect(enrollInRound).not.toHaveBeenCalled();
    expect(enrollInAuthoringRound).not.toHaveBeenCalled();
});

test('uses authoring enrollment rules and returns a UI-safe result', async () => {
    prisma.learning_paths.findFirst.mockResolvedValue(pathWith({
        id: 8, authoringType: 'MEDIA', authoringStatus: 'active', authoringVisibility: 'public',
        cohorts: [{ id: 12, status: 'open', authoringStatus: 'active', authoringVisibility: 'public' }],
    }));
    enrollInAuthoringRound.mockResolvedValue({ enrollment: { id: 9, courseId: 8, status: 'enrolled', userId: 7, organization_id: 1 }, pending: false });
    const body = await (await POST(request, context)).json();
    expect(enrollInAuthoringRound).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, courseId: 8, cohortId: 12 }));
    expect(body).toEqual({ success: true, learningPath: { id: 5, status: 'in_progress' }, enrollments: [{ id: 9, courseId: 8, status: 'enrolled', pending: false }] });
    expect(JSON.stringify(body)).not.toMatch(/userId|organization_id/);
});

test('does not bypass a closed public round', async () => {
    prisma.learning_paths.findFirst.mockResolvedValue(pathWith({ id: 8, cohorts: [{ id: 12, status: 'closed' }] }));
    const response = await POST(request, context);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'REGISTRATION_CLOSED' } });
    expect(enrollInRound).not.toHaveBeenCalled();
});

test.each(['abc', '1.5', '-1', '0x5'])('QA round 2 F16: path id %s is 404, never a 500', async (id) => {
    const response = await POST(new Request('http://localhost/api/paths/x/start', { method: 'POST' }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(404);
    expect(prisma.learning_paths.findFirst).not.toHaveBeenCalled();
});

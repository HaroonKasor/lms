/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user_learning_paths: { findMany: jest.fn() },
        enrollment: { findMany: jest.fn() },
        certificate: { findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));

import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const assignment = {
    status: 'in_progress',
    assigned_at: new Date('2026-11-01T00:00:00Z'),
    completed_at: null,
    learning_paths: {
        id: 1n, code: 'P1', title: 'เส้นทางงานออฟฟิศ', level: 'beginner', cover_path: null, has_certificate: true, status: 'published',
        learning_path_courses: [
            { order_no: 1, is_required: true, courses: { id: 53n, title: 'PDPA', level: 'all', estimatedMinutes: 70, coverImagePath: null, mediaCourseId: null } },
            { order_no: 2, is_required: true, courses: { id: 50n, title: 'Excel', level: 'all', estimatedMinutes: 90, coverImagePath: '/e.png', mediaCourseId: null } },
            { order_no: 3, is_required: true, courses: { id: 46n, title: 'Sheets', level: 'all', estimatedMinutes: 45, coverImagePath: null, mediaCourseId: 5n } },
            { order_no: 4, is_required: false, courses: { id: 47n, title: 'Rejected', level: 'all', estimatedMinutes: null, coverImagePath: null, mediaCourseId: null } },
        ],
    },
};

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    prisma.user_learning_paths.findMany.mockResolvedValue([assignment]);
    prisma.enrollment.findMany.mockResolvedValue([
        { id: 51n, courseId: 53n, status: 'completed', progressPercent: 100, startedAt: new Date(), completedAt: new Date('2026-11-11T00:00:00Z') },
        { id: 52n, courseId: 50n, status: 'in_progress', progressPercent: 55, startedAt: new Date(), completedAt: null },
        { id: 53n, courseId: 47n, status: 'rejected', progressPercent: 0, startedAt: null, completedAt: null },
    ]);
    prisma.certificate.findMany.mockResolvedValue([{ learningPathId: 1n, verifyCode: 'cert_path_x', issuedAt: new Date('2026-11-12T00:00:00Z'), status: 'issued' }]);
});

test('anonymous callers get the session response', async () => {
    requireSession.mockResolvedValueOnce({ session: null, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) });
    expect((await GET(new Request('http://localhost/api/me/paths'))).status).toBe(401);
});

test('returns the caller paths with per-course status and the certificate', async () => {
    const body = await (await GET(new Request('http://localhost/api/me/paths'))).json();
    expect(body.paths).toHaveLength(1);
    const [path] = body.paths;
    expect(path).toEqual(expect.objectContaining({ id: 1, title: 'เส้นทางงานออฟฟิศ', requiredCourses: 3, completedRequiredCourses: 1, progressPercent: 33, hasCertificate: true }));
    expect(path.certificate).toEqual({ status: 'issued', verifyCode: 'cert_path_x', issuedAt: '2026-11-12T00:00:00.000Z' });
    expect(path.courses.map((course) => [course.id, course.status, course.progressPercent])).toEqual([
        [53, 'COMPLETED', 100], [50, 'LEARNING', 55], [46, 'NOT_ENROLLED', 0], [47, 'REJECTED', 0],
    ]);
    expect(path.courses[2].isMedia).toBe(true);
});

test('queries are scoped to the caller and select no user rows', async () => {
    await GET(new Request('http://localhost/api/me/paths'));
    const pathQuery = prisma.user_learning_paths.findMany.mock.calls[0][0];
    expect(pathQuery.where).toEqual(expect.objectContaining({ user_id: 7, status: { not: 'cancelled' } }));
    expect(pathQuery.where.learning_paths).toEqual({ organization_id: 1, status: { in: ['published', 'archived'] } });
    expect(prisma.enrollment.findMany.mock.calls[0][0].where).toEqual(expect.objectContaining({ userId: 7, organization_id: 1 }));
    expect(prisma.certificate.findMany.mock.calls[0][0].where.OR).toEqual([{ userId: 7 }, { enrollment: { userId: 7 } }]);
    const selects = JSON.stringify([pathQuery.select, prisma.enrollment.findMany.mock.calls[0][0].select, prisma.certificate.findMany.mock.calls[0][0].select]);
    expect(selects).not.toMatch(/users|email|password|hash|recipientName/i);
});

test('a revoked path certificate is reported without its code', async () => {
    prisma.certificate.findMany.mockResolvedValue([{ learningPathId: 1n, verifyCode: 'cert_old', issuedAt: null, status: 'revoked' }]);
    const body = await (await GET(new Request('http://localhost/api/me/paths'))).json();
    expect(body.paths[0].certificate).toEqual({ status: 'revoked', verifyCode: null, issuedAt: null });
});

test('no paths → empty list without further queries; a database error is a coded 500', async () => {
    prisma.user_learning_paths.findMany.mockResolvedValueOnce([]);
    expect(await (await GET(new Request('http://localhost/api/me/paths'))).json()).toEqual({ paths: [] });
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    prisma.user_learning_paths.findMany.mockRejectedValueOnce(new Error('down'));
    const failed = await GET(new Request('http://localhost/api/me/paths'));
    expect(failed.status).toBe(500);
    expect((await failed.json()).error.code).toBe('INTERNAL_ERROR');
});

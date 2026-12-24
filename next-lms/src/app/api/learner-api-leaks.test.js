/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        enrollment: { findMany: jest.fn(), findFirst: jest.fn() },
        course_reviews: { groupBy: jest.fn() },
        mediaCourse: { findUnique: jest.fn() },
        mediaProgress: { findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({
    requireSession: jest.fn(async () => ({
        session: { uid: 7, role: 'learner', isAdmin: false },
        response: null,
    })),
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    listUserRoleCodes: jest.fn(async () => ['LEARNER']),
    resolveUserId: jest.fn(),
}));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({
        contentByCourseId: {},
        thumbnailByCourseId: {},
        autoApproveByCourseId: {},
        courseSettingsByCourseId: {},
    })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
    listContents: jest.fn(async () => []),
    evaluateLearnWindow: jest.fn(),
    evaluateRegisterWindow: jest.fn(),
}));
jest.mock('@/lib/server/notifications', () => ({
    createAdminNotification: jest.fn(),
    createNotification: jest.fn(),
}));
jest.mock('@/lib/server/mailer', () => ({
    hasMailConfig: jest.fn(() => false),
    sendEnrollmentSuccessEmail: jest.fn(),
}));
jest.mock('@/lib/course-authoring/certificates', () => ({
    issueCertificate: jest.fn(),
    requestCourseCertificate: jest.fn(),
}));

import prisma from '@/lib/prisma';
import { GET } from './enrollments/route';
import { GET as getPlayer } from './media-courses/[id]/player/route';

function keysDeep(value, out = []) {
    if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
    else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
            out.push(key);
            keysDeep(child, out);
        }
    }
    return out;
}

test('GET /api/enrollments selects and serializes no password or secret fields', async () => {
    prisma.enrollment.findMany.mockResolvedValue([{
        id: 21,
        userId: 7,
        courseId: 46,
        cohort_id: 46,
        organization_id: 1,
        status: 'enrolled',
        progressPercent: 0,
        enrolledAt: new Date('2026-01-01T00:00:00Z'),
        startedAt: null,
        completedAt: null,
        lastActivityAt: null,
        learningStartAt: null,
        learningEndAt: null,
        organization_users: {
            users: {
                id: 7,
                profile: { firstName: 'Demo', lastName: 'Learner', avatarUrl: null },
            },
        },
        courses: {
            id: 46,
            title: 'Course',
            categoryId: null,
            hasCertificate: false,
            certificateMode: 'none',
            requiresApproval: false,
            authoringType: null,
            authoringCertificate: null,
            autoApproveCertificate: null,
            quizzes: [],
            categories: null,
            sections: [],
        },
        certificates: null,
        learning_progress: [],
        quiz_attempts: [],
    }]);
    prisma.course_reviews.groupBy.mockResolvedValue([]);

    const response = await GET(new Request('http://localhost/api/enrollments'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(keysDeep(body).filter((key) => /password|hash|token|secret/i.test(key))).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    // QA round 2 F15: no username / email anywhere in the enrollment payload.
    expect(keysDeep(body).filter((key) => /^(email|username)$/i.test(key))).toEqual([]);
    expect(body[0].learner.fullName).toBe('Demo Learner');

    const selectKeys = keysDeep(prisma.enrollment.findMany.mock.calls[0][0].select);
    expect(selectKeys.filter((key) => /password|hash|token|secret/i.test(key))).toEqual([]);
    expect(selectKeys.filter((key) => /^(email|username)$/i.test(key))).toEqual([]);
});

test('GET /api/media-courses/:id/player returns no file paths, owners, editors or provider errors', async () => {
    // What a raw include would carry: the select must never ask for, nor pass on, any of it.
    const rawItem = {
        id: 4, title: 'คลิป', description: null, type: 'MP4', youtubeId: null, durationSec: 120, thumbnailPath: '/t.png',
        filePath: 'private/media/secret.mp4', createdById: 36, mimeType: 'video/mp4', sizeBytes: 999,
        transcript: { status: 'FAILED', language: 'th', segments: [], lastError: 'provider said: quota key=abc', editedById: 36 },
    };
    prisma.mediaCourse.findUnique.mockResolvedValue({
        id: 3, title: 'สื่อ', description: null, coverPath: null, completionMode: 'ALL_ITEMS', completionPercent: null, seekPolicy: 'FREE',
        learningStart: null, learningEnd: null, createdById: 36,
        items: [{ id: 10, sortOrder: 1, mediaItem: rawItem }],
    });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'in_progress' });
    prisma.mediaProgress.findMany.mockResolvedValue([{ id: 1, userId: 7, mediaCourseId: 3, mediaItemId: 4, watchedSeconds: 30, maxPositionSec: 30, completed: false, updatedAt: new Date() }]);
    const response = await getPlayer(new Request('http://localhost/api/media-courses/3/player'), { params: Promise.resolve({ id: '3' }) });
    expect(response.status).toBe(200);
    const body = await response.json();
    const forbidden = /filePath|createdById|lastError|editedById|userId|sizeBytes|mimeType|password|hash|token|secret/i;
    expect(keysDeep(body).filter((key) => forbidden.test(key))).toEqual([]);
    expect(JSON.stringify(body)).not.toMatch(/private\/media|quota key/);
    // The first query authorizes access; the payload query is the last call.
    const select = prisma.mediaCourse.findUnique.mock.calls.at(-1)[0].select;
    expect(select.items).toBeDefined();
    expect(keysDeep(select).filter((key) => forbidden.test(key))).toEqual([]);
    for (const call of prisma.mediaCourse.findUnique.mock.calls) expect(call[0].include).toBeUndefined();
});

test('QA round 2 F21: a missing media course is 404 before the access check', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue(null);
    prisma.enrollment.findFirst.mockClear();
    prisma.mediaCourse.findUnique.mockClear();
    const response = await getPlayer(new Request('http://localhost/api/media-courses/99999/player'), { params: Promise.resolve({ id: '99999' }) });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('NOT_FOUND');
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.findUnique).toHaveBeenCalledTimes(1);
});

test('4b item 13: a media course outside its own window is 403 NOT_AVAILABLE with a Thai message', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue({
        id: 3, title: 'สื่อ', description: null, coverPath: null, completionMode: 'ALL_ITEMS', completionPercent: null, seekPolicy: 'FREE',
        learningStart: new Date(Date.now() + 86400000), learningEnd: null, items: [],
    });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'in_progress' });
    const response = await getPlayer(new Request('http://localhost/api/media-courses/3/player'), { params: Promise.resolve({ id: '3' }) });
    expect(response.status).toBe(403);
    const { error } = await response.json();
    expect(error.code).toBe('NOT_AVAILABLE');
    expect(error.message).toMatch(/[฀-๿]/);
});

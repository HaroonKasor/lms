/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { enrollment: { findUnique: jest.fn() } } }));
jest.mock('@/lib/server/learning-db', () => ({
    createXapiStatement: jest.fn(), listXapiStatements: jest.fn(), normalizeUserKey: jest.fn(), upsertLearningProgress: jest.fn(),
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn() }));
jest.mock('@/lib/server/section-runtime', () => ({ resolveEffectiveCertificateConfig: jest.fn(() => ({ required: false, mode: 'none' })) }));
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn() }));

import prisma from '@/lib/prisma';
import { createNotification } from '@/lib/server/notifications';
import { requireSession } from '@/lib/server/auth';
import { createXapiStatement, listXapiStatements, upsertLearningProgress } from '@/lib/server/learning-db';
import { GET, POST } from './route';

const env = { enabled: process.env.TINCAN_ENABLED, origin: process.env.TINCAN_CONTENT_ORIGIN };

beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.TINCAN_ENABLED;
    delete process.env.TINCAN_CONTENT_ORIGIN;
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false, user: { username: 'learner' } }, response: null });
});

afterAll(() => {
    if (env.enabled === undefined) delete process.env.TINCAN_ENABLED; else process.env.TINCAN_ENABLED = env.enabled;
    if (env.origin === undefined) delete process.env.TINCAN_CONTENT_ORIGIN; else process.env.TINCAN_CONTENT_ORIGIN = env.origin;
});

const completed = {
    enrollmentId: 21, sectionId: 5, verb: 'completed',
    statement: { verb: { id: 'http://adlnet.gov/expapi/verbs/completed' }, result: { completion: true, success: true, score: { scaled: 1 } } },
};

test('QA round 2 F24: POST /api/xapi/statements is refused while TinCan is disabled, and nothing is written', async () => {
    const response = await POST(new Request('http://localhost/api/xapi/statements', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(completed),
    }));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('TINCAN_DISABLED');
    expect(createXapiStatement).not.toHaveBeenCalled();
    expect(upsertLearningProgress).not.toHaveBeenCalled();
});

test('QA round 2 F24: GET /api/xapi/statements is refused while TinCan is disabled', async () => {
    const response = await GET(new Request('http://localhost/api/xapi/statements?enrollmentId=21'));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('TINCAN_DISABLED');
    expect(listXapiStatements).not.toHaveBeenCalled();
});

test('QA round 2 F24: TINCAN_ENABLED without a content origin still counts as disabled', async () => {
    process.env.TINCAN_ENABLED = 'true';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const response = await POST(new Request('http://localhost/api/xapi/statements', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(completed),
    }));
    warn.mockRestore();
    expect(response.status).toBe(404);
    expect(createXapiStatement).not.toHaveBeenCalled();
});

test.each([true, false])('xAPI POST leaves COURSE_COMPLETED notification to the progress transaction (%s)', async (transitionedToCompleted) => {
    process.env.TINCAN_ENABLED = 'true';
    process.env.TINCAN_CONTENT_ORIGIN = 'https://fixture.example';
    requireSession.mockResolvedValueOnce({ session: { uid: 7, user: { username: 'learner' } }, response: null });
    createXapiStatement.mockResolvedValueOnce({ row: { id: 1 } });
    upsertLearningProgress.mockResolvedValueOnce({ meta: { transitionedToCompleted, enrollmentId: 21, organizationId: 1 } });
    prisma.enrollment.findUnique.mockResolvedValueOnce({
        id: 21, userId: 7, courseId: 46, courses: { title: 'Course', hasCertificate: false }, learning_progress: [],
    });
    const response = await POST(new Request('http://localhost/api/xapi/statements', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...completed.statement, object: { id: 'https://fixture.example/content/46' } }),
    }));
    expect(response.status).toBe(200);
    expect(upsertLearningProgress).toHaveBeenCalledTimes(1);
    expect(prisma.enrollment.findUnique).toHaveBeenCalledTimes(transitionedToCompleted ? 1 : 0);
    expect(createNotification).not.toHaveBeenCalled();
});

test('xAPI POST reports database pool exhaustion as temporary unavailability', async () => {
    process.env.TINCAN_ENABLED = 'true';
    process.env.TINCAN_CONTENT_ORIGIN = 'https://fixture.example';
    createXapiStatement.mockRejectedValueOnce({ code: 'P2024' });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await POST(new Request('http://localhost/api/xapi/statements', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...completed.statement, object: { id: 'https://fixture.example/content/46' } }),
        }));
        expect(response.status).toBe(503);
        expect(response.headers.get('Retry-After')).toBe('1');
        expect((await response.json()).error.code).toBe('SERVICE_UNAVAILABLE');
        expect(upsertLearningProgress).not.toHaveBeenCalled();
    } finally {
        log.mockRestore();
    }
});

test('xAPI GET reports database pool exhaustion as temporary unavailability', async () => {
    process.env.TINCAN_ENABLED = 'true';
    process.env.TINCAN_CONTENT_ORIGIN = 'https://fixture.example';
    listXapiStatements.mockRejectedValueOnce({ code: 'P2024' });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await GET(new Request('http://localhost/api/xapi/statements'));
        expect(response.status).toBe(503);
        expect(response.headers.get('Retry-After')).toBe('1');
        expect((await response.json()).error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
        log.mockRestore();
    }
});

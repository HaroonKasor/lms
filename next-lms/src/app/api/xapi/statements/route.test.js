/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/server/learning-db', () => ({
    createXapiStatement: jest.fn(), listXapiStatements: jest.fn(), normalizeUserKey: jest.fn(), upsertLearningProgress: jest.fn(),
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn() }));
jest.mock('@/lib/server/section-runtime', () => ({ resolveEffectiveCertificateConfig: jest.fn() }));
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { createXapiStatement, listXapiStatements, upsertLearningProgress } from '@/lib/server/learning-db';
import { GET, POST } from './route';

const env = { enabled: process.env.TINCAN_ENABLED, origin: process.env.TINCAN_CONTENT_ORIGIN };

beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.TINCAN_ENABLED;
    delete process.env.TINCAN_CONTENT_ORIGIN;
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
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

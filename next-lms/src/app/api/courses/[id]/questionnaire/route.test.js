/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findFirst: jest.fn() },
        questionnaire: { findFirst: jest.fn() },
        enrollment: { findFirst: jest.fn(), findUnique: jest.fn() },
        questionnaireResponse: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
        questionnaireAnswer: { createMany: jest.fn() },
        certificate: { findUnique: jest.fn() },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ requestCourseCertificate: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { clearRateLimitKey } from '@/lib/server/rate-limit';
import { GET, POST } from './route';

const learner = { uid: 7, role: 'LEARNER' };
const questionnaire = {
    id: 20n,
    title: 'แบบประเมินคอร์ส',
    enabled: true,
    requiredForCertificate: true,
    updatedAt: new Date('2026-11-13T00:00:00.000Z'),
    sections: [{
        id: 21n,
        title: 'ประเมินคอร์ส',
        order: 1,
        questions: [
            { id: 31n, type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, order: 1, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด', options: [] },
            { id: 32n, type: 'CHOICE', text: 'แนะนำหรือไม่', required: true, order: 2, scaleMinLabel: null, scaleMaxLabel: null, options: [{ id: 41n, label: 'แนะนำ', order: 1 }, { id: 42n, label: 'ไม่แนะนำ', order: 2 }] },
            { id: 33n, type: 'TEXT', text: 'ข้อเสนอแนะ', required: false, order: 3, scaleMinLabel: null, scaleMaxLabel: null, options: [] },
        ],
    }],
};

function request(url, method = 'GET', body) {
    return new Request(`http://localhost${url}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function params(id = '10') {
    return { params: Promise.resolve({ id }) };
}

function setupCompleted() {
    prisma.course.findFirst.mockResolvedValue({ id: 10n, createdById: 99n, questionnaireId: 20n });
    prisma.questionnaire.findFirst.mockResolvedValue(questionnaire);
    prisma.enrollment.findFirst.mockResolvedValue({ id: 50n, status: 'completed' });
    prisma.questionnaireResponse.findFirst.mockResolvedValue(null);
    prisma.questionnaireResponse.create.mockResolvedValue({ id: 60n });
    prisma.questionnaireAnswer.createMany.mockResolvedValue({ count: 3 });
    prisma.$transaction.mockImplementation(async (callback) => callback({
        questionnaireResponse: prisma.questionnaireResponse,
        questionnaireAnswer: prisma.questionnaireAnswer,
    }));
    prisma.certificate.findUnique.mockResolvedValue(null);
    requestCourseCertificate.mockResolvedValue({ issued: true });
}

beforeEach(() => {
    jest.clearAllMocks();
    clearRateLimitKey('questionnaire:7');
    requireSession.mockResolvedValue({ session: learner, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    prisma.questionnaire.findFirst.mockResolvedValue(questionnaire);
});

test.each([
    ['no questionnaire', { questionnaireId: null }, 'NOT_REQUIRED'],
    ['disabled questionnaire', { questionnaireId: 20n }, 'NOT_REQUIRED'],
])('GET returns %s', async (_label, course, status) => {
    prisma.course.findFirst.mockResolvedValue({
        id: 10n, createdById: 99n, publishStatus: 'published', visibility: 'public',
        categories: { isActive: true }, cohorts: [{ status: 'open' }], ...course,
    });
    if (course.questionnaireId) {
        prisma.questionnaire.findFirst.mockResolvedValue(null);
    }
    const response = await GET(request('/api/courses/10/questionnaire'), params());
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe(status);
});

test('GET returns AVAILABLE for a completed learner', async () => {
    setupCompleted();
    const response = await GET(request('/api/courses/10/questionnaire'), params());
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe('AVAILABLE');
});

test('GET returns ALREADY_ANSWERED', async () => {
    setupCompleted();
    prisma.questionnaireResponse.findFirst.mockResolvedValue({ id: 60n });
    const response = await GET(request('/api/courses/10/questionnaire'), params());
    expect((await response.json()).status).toBe('ALREADY_ANSWERED');
});

test.each([
    ['in progress', { id: 50n, status: 'in_progress' }],
    ['not enrolled', null],
])('GET returns NOT_ELIGIBLE for %s', async (_label, enrollment) => {
    setupCompleted();
    prisma.enrollment.findFirst.mockResolvedValue(enrollment);
    const response = await GET(request('/api/courses/10/questionnaire'), params());
    const body = await response.json();
    if (!enrollment) {
        expect(response.status).toBe(404);
    } else {
        expect(body.status).toBe('NOT_ELIGIBLE');
        expect(body.questionnaire).toBeNull();
    }
});

test('GET hides the questionnaire from an ineligible learner', async () => {
    setupCompleted();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 50n, status: 'in_progress' });
    const body = await (await GET(request('/api/courses/10/questionnaire'), params())).json();
    expect(body.questionnaire).toBeNull();
});

test('GET without a session returns 401', async () => {
    requireSession.mockResolvedValue({ session: null, response: {} });
    expect((await GET(request('/api/courses/10/questionnaire'), params())).status).toBe(401);
});

test('POST reports all required questions missing', async () => {
    setupCompleted();
    const response = await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [] }), params());
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.error.code).toBe('REQUIRED_UNANSWERED');
    expect(body.error.field).toBe('31');
    expect(body.missing).toEqual([31, 32]);
});

test('POST rejects an answer with the wrong question type', async () => {
    setupCompleted();
    const body = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 31, optionId: 41 }] }), params())).json();
    expect(body.error.code).toBe('INVALID_ANSWER_TYPE');
});

test.each([0, 6])('POST rejects scale value %s', async (scaleValue) => {
    setupCompleted();
    const body = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 31, scaleValue }, { questionId: 32, optionId: 41 }] }), params())).json();
    expect(body.error.code).toBe('INVALID_SCALE_VALUE');
});

test('POST rejects an option belonging to another question', async () => {
    setupCompleted();
    const body = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 32, optionId: 99 }] }), params())).json();
    expect(body.error.code).toBe('INVALID_OPTION');
});

test('POST rejects an unknown question and duplicate question', async () => {
    setupCompleted();
    let body = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 999, scaleValue: 5 }] }), params())).json();
    expect(body.error.code).toBe('INVALID_QUESTION');
    body = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 31, scaleValue: 4 }, { questionId: 32, optionId: 41 }] }), params())).json();
    expect(body.error.code).toBe('DUPLICATE_QUESTION');
});

test('POST rejects text longer than 2000 characters and malformed JSON', async () => {
    setupCompleted();
    const tooLong = await (await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 32, optionId: 41 }, { questionId: 33, textValue: 'x'.repeat(2001) }] }), params())).json();
    expect(tooLong.error.code).toBe('INVALID_TEXT');
    const malformed = new Request('http://localhost/api/courses/10/questionnaire', { method: 'POST', body: '{' });
    expect((await POST(malformed, params())).status).toBe(400);
});

test('POST rejects whitespace-only required text', async () => {
    setupCompleted();
    questionnaire.sections[0].questions[2].required = true;
    const body = await (await POST(request('/api/courses/10/questionnaire', 'POST', {
        answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 32, optionId: 41 }, { questionId: 33, textValue: '   ' }],
    }), params())).json();
    expect(body.error.code).toBe('REQUIRED_UNANSWERED');
    expect(body.error.field).toBe('33');
    questionnaire.sections[0].questions[2].required = false;
});

test('POST succeeds, then maps a unique constraint to ALREADY_ANSWERED', async () => {
    setupCompleted();
    const answers = { answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 32, optionId: 41 }, { questionId: 33, textValue: 'ดีมาก' }] };
    expect((await POST(request('/api/courses/10/questionnaire', 'POST', answers), params())).status).toBe(200);
    prisma.questionnaireResponse.create.mockRejectedValueOnce({ code: 'P2002' });
    const second = await POST(request('/api/courses/10/questionnaire', 'POST', answers), params());
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe('ALREADY_ANSWERED');
});

test('POST rejects an ineligible learner', async () => {
    setupCompleted();
    prisma.enrollment.findFirst.mockResolvedValue(null);
    const response = await POST(request('/api/courses/10/questionnaire', 'POST', { answers: [] }), params());
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('NOT_ELIGIBLE');
});

test.each([
    ['admin', { uid: 1, role: 'ADMIN', isAdmin: true }, 200],
    ['owner instructor', { uid: 99, role: 'INSTRUCTOR' }, 200],
    ['other instructor', { uid: 100, role: 'INSTRUCTOR' }, 404],
    ['learner', learner, 403],
])('preview allows %s according to role', async (_label, session, status) => {
    setupCompleted();
    requireSession.mockResolvedValue({ session, response: null });
    const response = await GET(request('/api/courses/10/questionnaire?preview=1'), params());
    expect(response.status).toBe(status);
});

test('POST never accepts preview mode', async () => {
    setupCompleted();
    const response = await POST(request('/api/courses/10/questionnaire?preview=1', 'POST', { answers: [] }), params());
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('REQUIRED_UNANSWERED');
});

test('POST rate limits after 20 writes', async () => {
    setupCompleted();
    const answers = { answers: [{ questionId: 31, scaleValue: 5 }, { questionId: 32, optionId: 41 }] };
    for (let index = 0; index < 20; index += 1) {
        expect((await POST(request('/api/courses/10/questionnaire', 'POST', answers), params())).status).toBe(200);
    }
    expect((await POST(request('/api/courses/10/questionnaire', 'POST', answers), params())).status).toBe(429);
});

/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        questionnaireAnswer: { findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/questionnaire/service', () => ({
    getQuestionnaire: jest.fn(),
    questionnaireAccess: jest.fn(async () => ({ read: true, write: true, courseIds: null })),
    flattenQuestions: jest.fn((questionnaire) => questionnaire.sections.flatMap((section) => section.questions)),
    parseId: (value) => (/^\d+$/.test(String(value)) ? Number(value) : null),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { getQuestionnaire, questionnaireAccess } from '@/lib/questionnaire/service';
import { GET } from './route';

const questionnaire = {
    id: 20n,
    sections: [{
        questions: [
            { id: 31n, type: 'SCALE', text: 'คะแนน', options: [] },
            { id: 32n, type: 'CHOICE', text: 'เลือก', options: [{ id: 41n, label: 'ใช่' }, { id: 42n, label: 'ไม่ใช่' }] },
            { id: 33n, type: 'TEXT', text: 'ข้อเสนอแนะ', options: [] },
        ],
    }],
};

function request(url) {
    return new Request(`http://localhost${url}`);
}

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'ADMIN', isAdmin: true }, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    getQuestionnaire.mockResolvedValue(questionnaire);
});

test('aggregates scale and choice results and limits text to latest 50', async () => {
    const now = new Date('2026-11-13T00:00:00.000Z');
    const answers = [
        { questionId: 31n, scaleValue: 3, optionId: null, textValue: null, response: { submittedAt: now } },
        { questionId: 31n, scaleValue: 5, optionId: null, textValue: null, response: { submittedAt: now } },
        { questionId: 32n, scaleValue: null, optionId: 41n, textValue: null, response: { submittedAt: now } },
        { questionId: 32n, scaleValue: null, optionId: 41n, textValue: null, response: { submittedAt: now } },
        { questionId: 32n, scaleValue: null, optionId: 42n, textValue: null, response: { submittedAt: now } },
        ...Array.from({ length: 51 }, (_, index) => ({
            questionId: 33n, scaleValue: null, optionId: null, textValue: `ข้อเสนอแนะ ${index}`,
            response: { submittedAt: new Date(now.getTime() - index) },
        })),
    ];
    prisma.questionnaireAnswer.findMany.mockResolvedValue(answers);
    const body = await (await GET(request('/api/admin/questionnaires/20/results'), { params: Promise.resolve({ id: '20' }) })).json();
    expect(body.questions[0]).toMatchObject({ counts: { 3: 1, 5: 1 }, average: 4 });
    expect(body.questions[1].counts).toEqual([
        { optionId: 41, label: 'ใช่', count: 2 },
        { optionId: 42, label: 'ไม่ใช่', count: 1 },
    ]);
    expect(body.questions[2].answers).toHaveLength(50);
    expect(JSON.stringify(body)).not.toMatch(/email|password|hash|token/i);
    expect(JSON.stringify(body)).not.toContain('learner');
});

describe('QA round 5 R5-1: results follow the read rule and the caller\'s courses', () => {
    const results = (url) => GET(request(url), { params: Promise.resolve({ id: '20' }) });
    beforeEach(() => {
        requireSession.mockResolvedValue({ session: { uid: 10, role: 'INSTRUCTOR' }, response: null });
        prisma.questionnaireAnswer.findMany.mockResolvedValue([]);
    });

    test('an instructor who cannot read the questionnaire gets 404 and no answers are loaded', async () => {
        questionnaireAccess.mockResolvedValueOnce({ read: false, write: false, courseIds: [] });
        expect((await results('/api/admin/questionnaires/20/results')).status).toBe(404);
        expect(prisma.questionnaireAnswer.findMany).not.toHaveBeenCalled();
    });

    test('an assigned instructor sees answers from the courses they teach only', async () => {
        questionnaireAccess.mockResolvedValueOnce({ read: true, write: false, courseIds: [46n, 47n] });
        expect((await results('/api/admin/questionnaires/20/results')).status).toBe(200);
        expect(prisma.questionnaireAnswer.findMany.mock.calls[0][0].where).toEqual({ response: { questionnaireId: 20n, courseId: { in: [46n, 47n] } } });
    });

    test('a courseId the instructor does not teach is 404', async () => {
        questionnaireAccess.mockResolvedValueOnce({ read: true, write: false, courseIds: [46n] });
        expect((await results('/api/admin/questionnaires/20/results?courseId=53')).status).toBe(404);
        expect(prisma.questionnaireAnswer.findMany).not.toHaveBeenCalled();
    });

    test('a courseId the instructor teaches narrows to that course', async () => {
        questionnaireAccess.mockResolvedValueOnce({ read: true, write: false, courseIds: [46n] });
        expect((await results('/api/admin/questionnaires/20/results?courseId=46')).status).toBe(200);
        expect(prisma.questionnaireAnswer.findMany.mock.calls[0][0].where).toEqual({ response: { questionnaireId: 20n, courseId: 46n } });
    });

    test('free-text answers carry no learner identity', async () => {
        questionnaireAccess.mockResolvedValueOnce({ read: true, write: false, courseIds: [46n] });
        prisma.questionnaireAnswer.findMany.mockResolvedValueOnce([{ questionId: 33n, textValue: 'ดีมาก', response: { submittedAt: new Date('2026-11-14T00:00:00Z') } }]);
        const body = await (await results('/api/admin/questionnaires/20/results')).json();
        expect(body.questions[2].answers[0]).toEqual({ text: 'ดีมาก', submittedAt: '2026-11-14T00:00:00.000Z' });
        expect(prisma.questionnaireAnswer.findMany.mock.calls[0][0].include.response).toEqual({ select: { submittedAt: true } });
    });
});

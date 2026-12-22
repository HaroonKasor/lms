/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        questionnaire: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        questionnaireSection: { findMany: jest.fn(), update: jest.fn(), create: jest.fn(), delete: jest.fn() },
        questionnaireQuestion: { update: jest.fn(), create: jest.fn(), updateMany: jest.fn(), delete: jest.fn() },
        questionnaireOption: { update: jest.fn(), create: jest.fn(), delete: jest.fn() },
        questionnaireAnswer: { count: jest.fn() },
        questionnaireResponse: { count: jest.fn(), findMany: jest.fn() },
        course: { updateMany: jest.fn(), count: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/questionnaire/service', () => {
    const actual = jest.requireActual('@/lib/questionnaire/service');
    return {
        ...actual,
        getQuestionnaire: jest.fn(),
        mapQuestionnaire: jest.fn(actual.mapQuestionnaire),
    };
});

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { getQuestionnaire } from '@/lib/questionnaire/service';
import { GET, PUT, PATCH, DELETE } from './route';
import { POST as duplicate } from './duplicate/route';

const admin = { uid: 1, role: 'ADMIN', isAdmin: true };
const owner = { uid: 9, role: 'INSTRUCTOR' };
const otherInstructor = { uid: 10, role: 'INSTRUCTOR' };
const source = {
    id: 20n,
    createdById: 9n,
    title: 'แบบประเมินเดิม',
    enabled: true,
    requiredForCertificate: true,
    updatedAt: new Date(),
    sections: [{
        id: 21n,
        title: 'ส่วนเดิม',
        order: 1,
        questions: [
            { id: 31n, type: 'TEXT', text: 'คำถามแรก', required: false, order: 1, scaleMinLabel: null, scaleMaxLabel: null, options: [] },
            { id: 32n, type: 'TEXT', text: 'คำถามที่มีคำตอบ', required: false, order: 2, scaleMinLabel: null, scaleMaxLabel: null, options: [] },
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

function params(id = '20') {
    return { params: Promise.resolve({ id }) };
}

function replacement() {
    return {
        title: 'แบบประเมินใหม่',
        enabled: true,
        requiredForCertificate: false,
        sections: [{
            id: 21,
            title: 'ส่วนเดิม',
            questions: [{ id: 31, type: 'TEXT', text: 'คำถามที่แก้แล้ว', required: true }],
        }],
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: admin, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    getQuestionnaire.mockResolvedValue(source);
    prisma.questionnaire.update.mockResolvedValue(source);
    prisma.questionnaireSection.findMany.mockResolvedValue([{ id: 21n, title: 'ส่วนเดิม', questions: source.sections[0].questions.map((question) => ({ ...question, options: [] })) }]);
    prisma.questionnaireSection.update.mockResolvedValue({ id: 21n });
    prisma.questionnaireSection.create.mockResolvedValue({ id: 22n });
    prisma.questionnaireQuestion.update.mockResolvedValue({ id: 31n });
    prisma.questionnaireQuestion.create.mockResolvedValue({ id: 33n });
    prisma.questionnaireOption.update.mockResolvedValue({ id: 41n });
    prisma.questionnaireOption.create.mockResolvedValue({ id: 42n });
    prisma.questionnaireAnswer.count.mockResolvedValue(0);
    prisma.course.count.mockResolvedValue(0);
    prisma.course.findMany.mockResolvedValue([]);
    prisma.questionnaire.findFirst.mockResolvedValue(source);
    prisma.$transaction.mockImplementation(async (value) => {
        if (typeof value === 'function') return value({
            questionnaire: prisma.questionnaire,
            questionnaireSection: prisma.questionnaireSection,
            questionnaireQuestion: prisma.questionnaireQuestion,
            questionnaireOption: prisma.questionnaireOption,
            questionnaireAnswer: prisma.questionnaireAnswer,
        });
        return Promise.all(value);
    });
});

test('GET returns the full structure', async () => {
    const body = await (await GET(request('/api/admin/questionnaires/20'), params())).json();
    expect(body.questionnaire.sections[0].questions).toHaveLength(2);
});

test('PUT preserves existing IDs and soft-deletes an answered missing question', async () => {
    prisma.questionnaireAnswer.count.mockImplementation(async ({ where }) => (where.questionId === 32n ? 1 : 0));
    const response = await PUT(request('/api/admin/questionnaires/20', 'PUT', replacement()), params());
    expect(response.status).toBe(200);
    expect(prisma.questionnaireSection.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 21n } }));
    expect(prisma.questionnaireQuestion.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 31n } }));
    expect(prisma.questionnaireQuestion.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 32n }, data: expect.objectContaining({ deletedAt: expect.any(Date) }) }));
    expect(prisma.questionnaireQuestion.delete).not.toHaveBeenCalled();
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entity: 'QUESTIONNAIRE' }));
});

test('PUT rejects changing the type of an answered question', async () => {
    prisma.questionnaireAnswer.count.mockImplementation(async ({ where }) => (where.questionId === 31n ? 1 : 0));
    const payload = replacement();
    payload.sections[0].questions[0].type = 'SCALE';
    const response = await PUT(request('/api/admin/questionnaires/20', 'PUT', payload), params());
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('ITEM_HAS_ANSWERS');
});

test('missing questionnaire returns NOT_FOUND for GET', async () => {
    getQuestionnaire.mockResolvedValue(null);
    const response = await GET(request('/api/admin/questionnaires/999999999'), params('999999999'));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('NOT_FOUND');
});

test.each([PUT, PATCH, DELETE])('an unrelated instructor gets 404 on another owner questionnaire (no id oracle, R5-3)', async (handler) => {
    requireSession.mockResolvedValue({ session: otherInstructor, response: null });
    const response = await handler(
        request('/api/admin/questionnaires/20', handler === PUT ? 'PUT' : handler === PATCH ? 'PATCH' : 'DELETE', handler === PUT ? replacement() : { enabled: false }),
        params(),
    );
    expect(response.status).toBe(404);
    expect(prisma.questionnaire.update).not.toHaveBeenCalled();
});

test('owner instructor can toggle questionnaire settings', async () => {
    requireSession.mockResolvedValue({ session: owner, response: null });
    const response = await PATCH(request('/api/admin/questionnaires/20', 'PATCH', { enabled: false, requiredForCertificate: true }), params());
    expect(response.status).toBe(200);
    expect(prisma.questionnaire.update).toHaveBeenCalledWith(expect.objectContaining({ data: { enabled: false, requiredForCertificate: true } }));
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entity: 'QUESTIONNAIRE' }));
});

test('duplicate creates a disabled copy without responses', async () => {
    prisma.questionnaire.create.mockResolvedValue({ ...source, id: 30n, title: 'สำเนา – แบบประเมินเดิม', enabled: false });
    const response = await duplicate(request('/api/admin/questionnaires/20', 'POST'), params());
    expect(response.status).toBe(201);
    expect(prisma.questionnaire.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ enabled: false, title: 'สำเนา – แบบประเมินเดิม' }),
    }));
});

test('delete soft-deletes, returns response count, unbinds courses, and audits', async () => {
    prisma.questionnaireResponse.count.mockResolvedValue(4);
    const body = await (await DELETE(request('/api/admin/questionnaires/20', 'DELETE'), params())).json();
    expect(body).toEqual({ ok: true, responseCount: 4 });
    expect(prisma.questionnaire.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date), enabled: false }) }));
    expect(prisma.course.updateMany).toHaveBeenCalledWith({ where: { questionnaireId: 20n }, data: { questionnaireId: null } });
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELETE', entity: 'QUESTIONNAIRE' }));
});

describe('QA round 5: assigned instructors read, only the creator or an admin writes', () => {
    beforeEach(() => {
        requireSession.mockResolvedValue({ session: otherInstructor, response: null });
        prisma.course.findMany.mockResolvedValue([{ id: 46n }]);
    });

    test('an assigned instructor may read the questionnaire of a course they teach', async () => {
        const response = await GET(request('/api/admin/questionnaires/20'), params());
        expect(response.status).toBe(200);
        expect(prisma.course.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ questionnaireId: 20n, course_instructors: { some: { userId: 10, organization_id: 1 } } }) }));
    });

    test.each([['PUT', PUT], ['PATCH', PATCH], ['DELETE', DELETE]])('an assigned instructor gets 403 on %s of a shared questionnaire (R5-2)', async (method, handler) => {
        const response = await handler(request('/api/admin/questionnaires/20', method, method === 'PUT' ? replacement() : method === 'PATCH' ? { enabled: false } : undefined), params());
        expect(response.status).toBe(403);
        expect(prisma.questionnaire.update).not.toHaveBeenCalled();
        expect(prisma.course.updateMany).not.toHaveBeenCalled();
    });

    test('PATCH checks ownership before the body (R5-3): a bad body on an invisible id is 404, not 400', async () => {
        prisma.course.findMany.mockResolvedValue([]);
        const response = await PATCH(request('/api/admin/questionnaires/20', 'PATCH', { title: 'pwn' }), params());
        expect(response.status).toBe(404);
    });

    test('the creator still gets 400 for a bad PATCH body', async () => {
        requireSession.mockResolvedValue({ session: owner, response: null });
        const response = await PATCH(request('/api/admin/questionnaires/20', 'PATCH', { title: 'pwn' }), params());
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_PATCH');
    });

    test('duplicate: invisible → 404, assigned read-only → 403', async () => {
        prisma.course.findMany.mockResolvedValueOnce([]);
        expect((await duplicate(request('/api/admin/questionnaires/20', 'POST'), params())).status).toBe(404);
        expect((await duplicate(request('/api/admin/questionnaires/20', 'POST'), params())).status).toBe(403);
        expect(prisma.questionnaire.create).not.toHaveBeenCalled();
    });
});

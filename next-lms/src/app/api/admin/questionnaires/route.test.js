/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        questionnaire: { create: jest.fn(), count: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { POST, GET } from './route';

const admin = { uid: 1, role: 'ADMIN', isAdmin: true };
const structure = {
    title: 'แบบประเมินการเรียน',
    enabled: true,
    requiredForCertificate: true,
    sections: [{
        title: 'ส่วนที่หนึ่ง',
        questions: [
            { type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด' },
            { type: 'CHOICE', text: 'จะแนะนำหรือไม่', required: true, options: [{ label: 'ใช่' }, { label: 'ไม่ใช่' }] },
            { type: 'TEXT', text: 'ข้อเสนอแนะ', required: false },
        ],
    }],
};
const created = {
    id: 20n,
    title: structure.title,
    enabled: true,
    requiredForCertificate: true,
    updatedAt: new Date('2026-11-13T00:00:00.000Z'),
    sections: [{
        id: 21n,
        title: 'ส่วนที่หนึ่ง',
        order: 1,
        questions: [
            { id: 31n, type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, order: 1, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด', options: [] },
            { id: 32n, type: 'CHOICE', text: 'จะแนะนำหรือไม่', required: true, order: 2, scaleMinLabel: null, scaleMaxLabel: null, options: [{ id: 41n, label: 'ใช่', order: 1 }, { id: 42n, label: 'ไม่ใช่', order: 2 }] },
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

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: admin, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    prisma.$transaction.mockImplementation(async (value) => {
        if (typeof value === 'function') return value({ questionnaire: prisma.questionnaire });
        return Promise.all(value);
    });
    prisma.questionnaire.create.mockResolvedValue(created);
});

test.each([
    ['without a session', { session: null, response: {} }, 401],
])('questionnaire list/create rejects %s', async (_label, auth, status) => {
    requireSession.mockResolvedValue(auth);
    expect((await GET(request('/api/admin/questionnaires'))).status).toBe(status);
    expect((await POST(request('/api/admin/questionnaires', 'POST', structure))).status).toBe(status);
});

test('questionnaire list/create rejects a learner with 403', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'LEARNER' }, response: null });
    expect((await GET(request('/api/admin/questionnaires'))).status).toBe(403);
    expect((await POST(request('/api/admin/questionnaires', 'POST', structure))).status).toBe(403);
});

test('creates a questionnaire and writes an audit entry', async () => {
    const response = await POST(request('/api/admin/questionnaires', 'POST', structure));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.questionnaire.sections[0].questions).toHaveLength(3);
    expect(body.questionnaire.sections[0].questions[1].options).toHaveLength(2);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'QUESTIONNAIRE' }));
});

test.each([
    ['0 sections', { ...structure, sections: [] }, 'TOO_FEW_SECTIONS'],
    ['21 sections', { ...structure, sections: Array.from({ length: 21 }, () => ({ title: '', questions: [{ type: 'TEXT', text: 'คำถาม' }] })) }, 'TOO_MANY_SECTIONS'],
    ['51 questions', { ...structure, sections: [{ title: '', questions: Array.from({ length: 51 }, () => ({ type: 'TEXT', text: 'คำถาม' })) }] }, 'TOO_MANY_QUESTIONS'],
    ['one choice option', { ...structure, sections: [{ title: '', questions: [{ type: 'CHOICE', text: 'คำถาม', options: [{ label: 'เดียว' }] }] }] }, 'INVALID_OPTIONS'],
    ['11 choice options', { ...structure, sections: [{ title: '', questions: [{ type: 'CHOICE', text: 'คำถาม', options: Array.from({ length: 11 }, (_, i) => ({ label: `ตัวเลือก ${i}` })) }] }] }, 'INVALID_OPTIONS'],
    ['41-character scale label', { ...structure, sections: [{ title: '', questions: [{ type: 'SCALE', text: 'คำถาม', scaleMinLabel: 'x'.repeat(41) }] }] }, 'INVALID_SCALE_LABEL'],
    ['201-character title', { ...structure, title: 'x'.repeat(201) }, 'INVALID_TITLE'],
])('create rejects %s', async (_label, payload, code) => {
    const body = await (await POST(request('/api/admin/questionnaires', 'POST', payload))).json();
    expect(body.error.code).toBe(code);
});

test('GET lists questionnaire rows with aggregate fields', async () => {
    prisma.questionnaire.count.mockResolvedValue(1);
    prisma.questionnaire.findMany.mockResolvedValue([{
        id: 20n,
        title: 'แบบประเมิน',
        enabled: true,
        updatedAt: new Date(),
        _count: { courses: 2, responses: 4 },
        sections: [{ _count: { questions: 3 } }],
    }]);
    prisma.$transaction.mockResolvedValue([1, [{
        id: 20n, title: 'แบบประเมิน', enabled: true, updatedAt: new Date(),
        _count: { courses: 2, responses: 4 }, sections: [{ _count: { questions: 3 } }],
    }]]);
    const body = await (await GET(request('/api/admin/questionnaires?page=1&pageSize=20'))).json();
    expect(body.items[0]).toMatchObject({ questionCount: 3, courseCount: 2, responseCount: 4 });
});

test('GET excludes soft-deleted questionnaires', async () => {
    prisma.questionnaire.count.mockResolvedValue(0);
    prisma.questionnaire.findMany.mockResolvedValue([]);
    prisma.$transaction.mockResolvedValue([0, []]);
    const body = await (await GET(request('/api/admin/questionnaires'))).json();
    expect(body.items).toEqual([]);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.questionnaire.count).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ deletedAt: null }),
    }));
});

test('treats LIKE wildcard query characters literally', async () => {
    prisma.questionnaire.findMany.mockResolvedValue([{
        id: 20n, title: 'Normal title', enabled: true, updatedAt: new Date(),
        _count: { courses: 0, responses: 0 }, sections: [],
    }]);
    const body = await (await GET(request('/api/admin/questionnaires?q=%%'))).json();
    expect(body.items).toEqual([]);
    expect(body.total).toBe(0);
});

test('rejects string booleans', async () => {
    const body = await (await POST(request('/api/admin/questionnaires', 'POST', { ...structure, enabled: 'false' }))).json();
    expect(body.error.code).toBe('INVALID_STRUCTURE');
    expect(body.error.field).toBe('enabled');
});

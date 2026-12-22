/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findFirst: jest.fn(), update: jest.fn() },
        questionnaire: { findFirst: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { PUT } from './route';

const admin = { uid: 1, role: 'ADMIN', isAdmin: true };
const owner = { uid: 9, role: 'INSTRUCTOR' };
const other = { uid: 10, role: 'INSTRUCTOR' };

function request(body) {
    return new Request('http://localhost/api/admin/courses/10/questionnaire', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
}

const params = { params: Promise.resolve({ id: '10' }) };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: admin, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    prisma.course.findFirst.mockResolvedValue({ id: 10n, createdById: 9n });
    prisma.questionnaire.findFirst.mockResolvedValue({ id: 20n });
    prisma.course.update.mockResolvedValue({ id: 10n });
});

test.each([
    ['admin', admin, 200],
    ['owner instructor', owner, 200],
])('allows %s to bind a questionnaire', async (_label, session, status) => {
    requireSession.mockResolvedValue({ session, response: null });
    const response = await PUT(request({ questionnaireId: 20 }), params);
    expect(response.status).toBe(status);
    expect(writeAdminAudit).toHaveBeenCalled();
});

test('rejects another instructor from binding the course', async () => {
    requireSession.mockResolvedValue({ session: other, response: null });
    const response = await PUT(request({ questionnaireId: 20 }), params);
    expect([403, 404]).toContain(response.status);
});

test.each([
    ['unknown', null],
    ['deleted', null],
])('rejects %s questionnaire binding', async (_label, questionnaire) => {
    prisma.questionnaire.findFirst.mockResolvedValue(questionnaire);
    const response = await PUT(request({ questionnaireId: 99 }), params);
    expect([400, 404]).toContain(response.status);
});

test('allows removing a questionnaire binding', async () => {
    const response = await PUT(request({ questionnaireId: null }), params);
    expect(response.status).toBe(200);
    expect(prisma.course.update).toHaveBeenCalledWith(expect.objectContaining({ data: { questionnaireId: null } }));
});

test('rejects a string questionnaire id', async () => {
    const response = await PUT(request({ questionnaireId: '20' }), params);
    expect(response.status).toBe(400);
    expect((await response.json()).error.field).toBe('questionnaireId');
});

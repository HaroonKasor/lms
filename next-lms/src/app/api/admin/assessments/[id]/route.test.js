/** @jest-environment node */
jest.mock('@/lib/prisma', () => {
    const model = () => ({ findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() });
    return { __esModule: true, default: { assessment: model(), assessmentSkill: model(), assessmentQuestion: model(), assessmentOption: model(), assessmentLevelRule: model(), assessmentRecommendation: model(), assessmentResult: model(), $transaction: jest.fn(), $queryRaw: jest.fn() } };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import * as assessment from './route';
import * as assessments from '../route';
import * as skills from './skills/route';
import * as skill from './skills/[skillId]/route';
import * as questions from './questions/route';
import * as question from './questions/[questionId]/route';
import * as options from './options/route';
import * as option from './options/[optionId]/route';
import * as rules from './level-rules/route';
import * as rule from './level-rules/[ruleId]/route';
import * as recommendations from './recommendations/route';
import * as recommendation from './recommendations/[recommendationId]/route';
import * as results from './results/route';
import * as reorder from './reorder/route';
import * as publish from './publish/route';
import * as archive from './archive/route';

const cases = [
    ['GET', '', assessment], ['PATCH', '', assessment], ['DELETE', '', assessment],
    ['GET', '/skills', skills], ['POST', '/skills', skills],
    ['PATCH', '/skills/7', skill], ['DELETE', '/skills/7', skill],
    ['GET', '/questions', questions], ['POST', '/questions', questions],
    ['PATCH', '/questions/7', question], ['DELETE', '/questions/7', question],
    ['POST', '/options', options], ['PATCH', '/options/7', option], ['DELETE', '/options/7', option],
    ['POST', '/level-rules', rules], ['PATCH', '/level-rules/7', rule], ['DELETE', '/level-rules/7', rule],
    ['POST', '/recommendations', recommendations], ['PATCH', '/recommendations/7', recommendation], ['DELETE', '/recommendations/7', recommendation],
    ['GET', '/results', results], ['POST', '/reorder', reorder], ['POST', '/publish', publish], ['POST', '/archive', archive],
];
const request = (method, path, body = {}) => new Request(`http://localhost/api/admin/assessments${path}`, {
    method, headers: { 'content-type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
});
const context = (id = '999999999') => ({ params: Promise.resolve({ id, skillId: '7', questionId: '7', optionId: '7', ruleId: '7', recommendationId: '7' }) });

beforeEach(() => {
    jest.resetAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
    prisma.assessment.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation((work) => work(prisma));
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.assessmentResult.findFirst.mockResolvedValue(null);
});

test.each(cases)('%s %s returns coded 404 for an unknown parent before child access', async (method, path, handlers) => {
    const response = await handlers[method](request(method, `/999999999${path}`), context());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'ASSESSMENT_NOT_FOUND', message: expect.any(String) } });
    expect(prisma.assessmentSkill.findMany).not.toHaveBeenCalled();
    expect(prisma.assessmentSkill.create).not.toHaveBeenCalled();
    expect(prisma.assessmentQuestion.findFirst).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test.each(cases)('%s %s checks administrator authorization before looking up the parent', async (method, path, handlers) => {
    requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 403 }) });
    expect((await handlers[method](request(method, `/999999999${path}`), context())).status).toBe(403);
    expect(requireSession).toHaveBeenCalledWith(expect.any(Request), { requireAdmin: true });
    expect(prisma.assessment.findUnique).not.toHaveBeenCalled();
});

test('skill create maps a parent deletion after the existence check to coded 404', async () => {
    prisma.assessment.findUnique.mockResolvedValueOnce({ id: 7 }).mockResolvedValueOnce(null);
    prisma.assessmentSkill.create.mockRejectedValueOnce({ code: 'P2003', message: 'private database detail' });
    const response = await skills.POST(request('POST', '/7/skills', { name: 'x' }), context('7'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'ASSESSMENT_NOT_FOUND', message: expect.any(String) } });
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('child delete maps a concurrent record deletion to coded 404', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7 });
    prisma.assessmentSkill.findFirst.mockResolvedValue({ id: 7 });
    prisma.assessmentSkill.delete.mockRejectedValueOnce({ code: 'P2025', message: 'private database detail' });
    const response = await skill.DELETE(request('DELETE', '/7/skills/7'), context('7'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('top-level create maps a missing foreign key to coded 404', async () => {
    prisma.assessment.create.mockRejectedValueOnce({ code: 'P2003', message: 'private database detail' });
    const response = await assessments.POST(request('POST', '', { slug: 'qa-cxa', title: 'QA' }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
});


test.each(['0', '-1', '1e2', '9007199254740992', 'abc'])('invalid parent ID %s is never queried', async (id) => {
    const response = await skills.GET(request('GET', `/${id}/skills`), context(id));
    expect(response.status).toBe(404);
    expect(prisma.assessment.findUnique).not.toHaveBeenCalled();
});

test('foreign-key failure while deleting an existing record is a conflict', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7, status: 'DRAFT' });
    prisma.$queryRaw.mockResolvedValue([{ status: 'DRAFT' }]);
    prisma.assessment.delete.mockRejectedValueOnce({ code: 'P2003', message: 'private database detail' });
    const response = await assessment.DELETE(request('DELETE', '/7'), context('7'));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: 'ASSESSMENT_IN_USE', message: expect.any(String) } });
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('skill creation validates text type and preserves a successful audited create', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7 });
    const bad = await skills.POST(request('POST', '/7/skills', { name: ['x'] }), context('7'));
    expect(bad.status).toBe(400);
    expect(prisma.assessmentSkill.create).not.toHaveBeenCalled();
    prisma.assessmentSkill.create.mockResolvedValueOnce({ id: 8, assessmentId: 7, name: 'x', sortOrder: 0 });
    const success = await skills.POST(request('POST', '/7/skills', { name: 'x' }), context('7'));
    expect(success.status).toBe(201);
    expect(prisma.assessmentSkill.create).toHaveBeenCalledWith({ data: { assessmentId: 7, name: 'x', sortOrder: 0 }, select: { id: true, assessmentId: true, name: true, sortOrder: true } });
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'ASSESSMENT_SKILL', entityId: 8 }));
});

test('unexpected Prisma failure is a generic coded 500', async () => {
    prisma.assessment.findMany.mockRejectedValueOnce({ code: 'P1001', message: 'private database detail' });
    const response = await assessments.GET(request('GET', ''));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: expect.any(String) } });
});


test('a session lookup failure does not disclose parent existence', async () => {
    requireSession.mockRejectedValueOnce({ code: 'P2025', message: 'private database detail' });
    const response = await skills.GET(request('GET', '/7/skills'), context('7'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: expect.any(String) } });
    expect(prisma.assessment.findUnique).not.toHaveBeenCalled();
});

test('duplicate level rule retains the existing validation status with a coded response', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7 });
    prisma.assessmentSkill.findFirst.mockResolvedValue({ id: 7 });
    prisma.assessmentLevelRule.create.mockRejectedValueOnce({ code: 'P2002', message: 'private database detail' });
    const response = await rules.POST(request('POST', '/7/level-rules', { skillId: 7, level: 'beginner', minPercent: 0 }), context('7'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'INVALID_ASSESSMENT_FIELDS', message: expect.any(String) } });
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test.each([
    ['PUBLISHED', null],
    ['ARCHIVED', { id: 17 }],
    ['ARCHIVED', null],
    ['DRAFT', { id: 17 }],
])('DELETE refuses %s assessment with result %p', async (status, result) => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7, status });
    prisma.$queryRaw.mockResolvedValue([{ status }]);
    prisma.assessmentResult.findFirst.mockResolvedValue(result);

    const response = await assessment.DELETE(request('DELETE', '/7'), context('7'));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
        error: { code: 'ASSESSMENT_IN_USE', message: 'ลบได้เฉพาะแบบประเมินฉบับร่างที่ยังไม่มีผลการประเมิน' },
    });
    expect(prisma.assessment.delete).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('DELETE locks the draft before checking results and deleting in the same transaction', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7, status: 'DRAFT' });
    prisma.$queryRaw.mockResolvedValue([{ status: 'DRAFT' }]);
    const response = await assessment.DELETE(request('DELETE', '/7'), context('7'));
    expect(response.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(prisma.assessmentResult.findFirst).toHaveBeenCalledWith({ where: { assessmentId: 7 }, select: { id: true } });
    expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.assessmentResult.findFirst.mock.invocationCallOrder[0]);
    expect(prisma.assessmentResult.findFirst.mock.invocationCallOrder[0]).toBeLessThan(prisma.assessment.delete.mock.invocationCallOrder[0]);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELETE', entityId: 7 }));
});

test('publishing an empty assessment returns coded Thai validation with details and never updates', async () => {
    prisma.assessment.findUnique.mockResolvedValue({ id: 7, status: 'DRAFT', skills: [], questions: [], levelRules: [] });
    const response = await publish.POST(request('POST', '/7/publish'), context('7'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
        error: { code: 'INVALID_ASSESSMENT_FIELDS', message: 'แบบประเมินยังไม่พร้อมเผยแพร่' },
        valid: false, errors: ['แบบประเมินต้องมีอย่างน้อย 1 ทักษะ'], warnings: [],
    });
    expect(prisma.assessment.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

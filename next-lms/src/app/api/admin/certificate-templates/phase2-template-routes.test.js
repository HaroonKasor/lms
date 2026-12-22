/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        certificateTemplate: {
            findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), updateMany: jest.fn(),
        },
        $transaction: jest.fn(),
        course: { findFirst: jest.fn(), update: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/certificates/templates', () => ({
    readTemplateRequest: jest.fn(),
    validateTemplateInput: jest.fn(),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { readTemplateRequest, validateTemplateInput } from '@/lib/certificates/templates';
import { GET, POST } from './route';
import { GET as getOne, PATCH, DELETE } from './[id]/route';
import { PUT as bindTemplate } from '../courses/[id]/certificate-template/route';

const admin = { uid: 3, isAdmin: true };
const params = (id) => ({ params: Promise.resolve({ id: String(id) }) });
const request = (body) => new Request('http://localhost/api/admin/certificate-templates', {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
});
const template = { id: 4, name: 'Template', fields: {}, isDefault: false, version: 1 };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: admin, response: null });
    readTemplateRequest.mockResolvedValue({ input: { name: 'Template', fields: {} } });
    validateTemplateInput.mockReturnValue({ data: { name: 'Template', fields: {} } });
    prisma.$transaction.mockImplementation(async (run) => run(prisma));
    prisma.certificateTemplate.findMany.mockResolvedValue([template]);
    prisma.certificateTemplate.findUnique.mockResolvedValue(template);
    prisma.certificateTemplate.create.mockResolvedValue(template);
    prisma.certificateTemplate.update.mockResolvedValue(template);
    prisma.course.findFirst.mockResolvedValue({ id: 8 });
    readJsonBody.mockResolvedValue({ data: { templateId: null } });
});

test('certificate template CRUD works', async () => {
    expect((await GET(request())).status).toBe(200);
    expect((await POST(request({}))).status).toBe(201);
    expect((await getOne(request(), params(4))).status).toBe(200);
    expect((await PATCH(request({}), params(4))).status).toBe(200);
    expect((await DELETE(request(), params(4))).status).toBe(200);
});

test('certificate template validation returns field errors for invalid positions and names', async () => {
    validateTemplateInput.mockReturnValueOnce({ error: 'name' });
    expect((await POST(request({}))).status).toBe(400);
    validateTemplateInput.mockReturnValueOnce({ error: 'fields' });
    expect((await PATCH(request({}), params(4))).status).toBe(400);
});

test('template upload rejects fake PNGs and SVGs with 400 and oversized files with 413', async () => {
    readTemplateRequest.mockResolvedValueOnce({ error: 'background' });
    expect((await POST(request({}))).status).toBe(400);
    readTemplateRequest.mockResolvedValueOnce({ error: 'too_large' });
    expect((await POST(request({}))).status).toBe(413);
});

test('certificate template binding falls back to the default when templateId is null', async () => {
    const response = await bindTemplate(request({ templateId: null }), params(8));
    expect(response.status).toBe(200);
    expect(prisma.course.update).toHaveBeenCalledWith({ where: { id: 8 }, data: { certificateTemplateId: null } });
});

test('certificate template routes are admin-only', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 403 }) });
    expect((await GET(request())).status).toBe(403);
    expect((await bindTemplate(request({ templateId: null }), params(8))).status).toBe(403);
});

test('every certificate template change is audited', async () => {
    await POST(request({}));
    await PATCH(request({}), params(4));
    await DELETE(request(), params(4));
    await bindTemplate(request({ templateId: null }), params(8));
    expect(writeAdminAudit).toHaveBeenCalledTimes(4);
    expect(writeAdminAudit.mock.calls.map(([entry]) => entry.action)).toEqual(['CREATE', 'UPDATE', 'DELETE', 'BIND']);
});

test.each(['abc', '1.5', '-1', '1e3'])('QA round 2 F16: template id %s is 404 on GET/PATCH/DELETE, never a 500', async (id) => {
    for (const handler of [getOne, PATCH, DELETE]) {
        const response = await handler(request(), params(id));
        expect(response.status).toBe(404);
        expect((await response.json()).error.code).toBe('NOT_FOUND');
    }
    expect(prisma.certificateTemplate.findUnique).not.toHaveBeenCalled();
});

test('4b item 11: instructors list templates read-only (names only); writes stay admin-only', async () => {
    const instructor = { uid: 37, role: 'instructor', isAdmin: false };
    requireSession.mockImplementation(async (_request, options = {}) => (options.allowInstructor
        ? { session: instructor, response: null }
        : { session: null, response: new Response(null, { status: 403 }) }));
    prisma.certificateTemplate.findMany.mockResolvedValue([{ id: 4n, name: 'Template', isDefault: true }]);
    const list = await GET(request());
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ items: [{ id: 4, name: 'Template', isDefault: true }] });
    expect(prisma.certificateTemplate.findMany.mock.calls[0][0].select).toEqual({ id: true, name: true, isDefault: true });
    expect((await POST(request({}))).status).toBe(403);
    expect((await PATCH(request({}), params(4))).status).toBe(403);
    expect((await DELETE(request(), params(4))).status).toBe(403);
    expect(prisma.certificateTemplate.create).not.toHaveBeenCalled();
});

/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { assessment: { findUnique: jest.fn() }, assessmentSkill: { findMany: jest.fn(), create: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET, POST } from './route';

const context = { params: Promise.resolve({ id: '999999999' }) };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
    prisma.assessment.findUnique.mockResolvedValue(null);
});

test('unknown assessment sub-resources return coded ASSESSMENT_NOT_FOUND before child queries or FK writes', async () => {
    const get = await GET(new Request('http://localhost/api/admin/assessments/999999999/skills'), context);
    expect(get.status).toBe(404);
    expect(await get.json()).toMatchObject({ error: { code: 'ASSESSMENT_NOT_FOUND' } });
    const post = await POST(new Request('http://localhost/api/admin/assessments/999999999/skills', { method: 'POST', body: '{}' }), context);
    expect(post.status).toBe(404);
    expect(await post.json()).toMatchObject({ error: { code: 'ASSESSMENT_NOT_FOUND' } });
    expect(prisma.assessmentSkill.create).not.toHaveBeenCalled();
});

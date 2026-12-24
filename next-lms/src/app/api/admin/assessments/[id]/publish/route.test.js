/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $transaction: jest.fn() } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/assessment/repository', () => ({ findAssessmentById: jest.fn(), assessmentSelect: { id: true, status: true } }));
jest.mock('@/lib/assessment/validation', () => ({ validateAssessmentForPublish: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { findAssessmentById } from '@/lib/assessment/repository';
import { validateAssessmentForPublish } from '@/lib/assessment/validation';
import { POST } from './route';

const published = { id: 7, status: 'PUBLISHED' };
const archived = { id: 7, status: 'ARCHIVED' };
const tx = { assessment: { updateMany: jest.fn(), findUnique: jest.fn() } };
const publish = () => POST(new Request('http://localhost/api/admin/assessments/7/publish', { method: 'POST' }), { params: Promise.resolve({ id: '7' }) });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true } });
    findAssessmentById.mockResolvedValue({ id: 7, status: 'DRAFT' });
    validateAssessmentForPublish.mockReturnValue({ valid: true, warnings: [] });
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    tx.assessment.updateMany.mockResolvedValue({ count: 1 });
    tx.assessment.findUnique.mockResolvedValue(published);
});

test('publishes through a conditional update on allowed statuses', async () => {
    const response = await publish();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ assessment: published, warnings: [] });
    expect(tx.assessment.updateMany).toHaveBeenCalledWith({
        where: { id: 7, status: { in: ['DRAFT', 'PUBLISHED'] } }, data: { status: 'PUBLISHED' },
    });
    expect(writeAdminAudit).toHaveBeenCalledTimes(1);
});

test.each([false, true])('refuses an archived assessment even when archival races publication (%s)', async (race) => {
    if (race) {
        tx.assessment.updateMany.mockResolvedValue({ count: 0 });
        tx.assessment.findUnique.mockResolvedValue(archived);
    } else {
        findAssessmentById.mockResolvedValue(archived);
    }
    const response = await publish();
    expect(response.status).toBe(409);
    expect((await response.json()).error).toEqual({ code: 'ASSESSMENT_ARCHIVED', message: 'ไม่สามารถเผยแพร่แบบประเมินที่เก็บถาวรแล้ว' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(race ? 1 : 0);
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('logs only error metadata and returns a coded 500 on an unexpected failure', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    prisma.$transaction.mockRejectedValueOnce(Object.assign(new Error('private fixture'), { code: 'P2024' }));
    try {
        const response = await publish();
        expect(response.status).toBe(500);
        expect((await response.json()).error.code).toBe('INTERNAL_ERROR');
        expect(log).toHaveBeenCalledWith('[assessment] request failed', { name: 'Error', code: 'P2024' });
        expect(JSON.stringify(log.mock.calls)).not.toContain('private fixture');
    } finally {
        log.mockRestore();
    }
});

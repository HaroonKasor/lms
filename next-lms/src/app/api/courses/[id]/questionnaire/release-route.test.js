/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { course: { findFirst: jest.fn() }, enrollment: { findFirst: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner' }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/questionnaire/release', () => ({ releaseCertificateAfterQuestionnaire: jest.fn() }));
jest.mock('@/lib/questionnaire/service', () => ({
    ...jest.requireActual('@/lib/questionnaire/service'),
    getQuestionnaire: jest.fn(async () => ({ id: 20, requiredForCertificate: true, sections: [] })),
    submitQuestionnaire: jest.fn(),
}));

import prisma from '@/lib/prisma';
import { releaseCertificateAfterQuestionnaire } from '@/lib/questionnaire/release';
import { submitQuestionnaire } from '@/lib/questionnaire/service';
import { POST } from './route';

const post = () => POST(new Request('http://localhost/api/courses/10/questionnaire', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers: [] }) }), { params: Promise.resolve({ id: '10' }) });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.course.findFirst.mockResolvedValue({ id: 10n, questionnaireId: 20n });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 50n });
});

test('a released certificate is reported', async () => {
    releaseCertificateAfterQuestionnaire.mockResolvedValue(true);
    expect(await (await post()).json()).toEqual({ ok: true, certificateReady: true });
    expect(releaseCertificateAfterQuestionnaire).toHaveBeenCalledWith({ enrollmentId: 50n, courseId: 10n });
});

test('a failed release does not turn saved answers into a 500', async () => {
    releaseCertificateAfterQuestionnaire.mockRejectedValue(new Error('lock wait timeout'));
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, certificateReady: false });
});

test('a retry after the answers were stored re-runs the (issue-once) release and still says ALREADY_ANSWERED', async () => {
    submitQuestionnaire.mockRejectedValue(Object.assign(new Error('dup'), { code: 'ALREADY_ANSWERED', status: 409 }));
    releaseCertificateAfterQuestionnaire.mockResolvedValue(true);
    const response = await post();
    expect(response.status).toBe(409);
    expect(releaseCertificateAfterQuestionnaire).toHaveBeenCalledTimes(1);
});

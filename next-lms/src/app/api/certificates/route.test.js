/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        certificate: { findMany: jest.fn() },
        certificateRequest: { findMany: jest.fn() },
        enrollment: { findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(), resolveUserId: jest.fn(), getUserDisplayName: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { GET } from './route';

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    prisma.certificate.findMany.mockResolvedValue([]);
    prisma.certificateRequest.findMany.mockResolvedValue([]);
    prisma.enrollment.findMany.mockResolvedValue([{
        id: 50n,
        userId: 7n,
        courseId: 10n,
        courses: { title: 'คอร์สที่ต้องตอบแบบสอบถาม', questionnaireId: 22n },
        questionnaireResponses: [],
    }]);
});

test('certificate list reports the questionnaire gate reason', async () => {
    const response = await GET(new Request('http://localhost/api/certificates'));
    const body = await response.json();
    expect(body).toEqual([expect.objectContaining({
        courseId: 10,
        reasonCode: 'QUESTIONNAIRE_REQUIRED',
        status: 'pending',
    })]);
});

const courseCertificate = {
    id: 1n, enrollmentId: 51n, learningPathId: null, userId: 7n, verifyCode: 'cert_course_1234567890', recipientName: 'มานี', issuedAt: new Date('2026-11-10T00:00:00Z'), status: 'issued',
    enrollment: { userId: 7n, courseId: 53n, questionnaireResponses: [], courses: { title: 'PDPA ภาคปฏิบัติ', questionnaire: null } },
    learningPath: null,
};
const pathCertificate = {
    id: 3n, enrollmentId: null, learningPathId: 1n, userId: 7n, verifyCode: 'cert_path_1234567890', recipientName: 'มานี', issuedAt: new Date('2026-11-11T00:00:00Z'), status: 'issued',
    enrollment: null,
    learningPath: { id: 1n, title: 'เส้นทางงานออฟฟิศ', learning_path_courses: [{ courses: { id: 53n, title: 'PDPA ภาคปฏิบัติ' } }, { courses: { id: 54n, title: 'Excel' } }] },
};

test('certificate list returns both course and path certificates of the caller', async () => {
    prisma.enrollment.findMany.mockResolvedValue([]);
    prisma.certificate.findMany.mockResolvedValue([pathCertificate, courseCertificate]);
    const body = await (await GET(new Request('http://localhost/api/certificates'))).json();
    expect(body).toEqual([
        expect.objectContaining({ id: 3, kind: 'path', learningPathId: 1, courseId: null, courseName: 'เส้นทางงานออฟฟิศ', pathName: 'เส้นทางงานออฟฟิศ', userId: 7, learningPath: { id: 1, title: 'เส้นทางงานออฟฟิศ', courses: [{ id: 53, title: 'PDPA ภาคปฏิบัติ' }, { id: 54, title: 'Excel' }] } }),
        expect.objectContaining({ id: 1, kind: 'course', learningPathId: null, courseId: 53, courseName: 'PDPA ภาคปฏิบัติ', userId: 7, learningPath: null }),
    ]);
});

test('certificate list query reaches path certificates through the holder column, scoped to the organisation', async () => {
    prisma.enrollment.findMany.mockResolvedValue([]);
    await GET(new Request('http://localhost/api/certificates'));
    const { where, select } = prisma.certificate.findMany.mock.calls[0][0];
    expect(where.OR).toEqual([
        { enrollment: { userId: 7, organization_id: 1 } },
        { userId: 7, learningPathId: { not: null }, learningPath: { organization_id: 1 } },
    ]);
    expect(where.status).toBe('issued');
    expect(select).toBeDefined();
    expect(JSON.stringify(select)).not.toMatch(/password|hash|token|email|organization_users/i);
});

test('an issued course certificate still held by its questionnaire is listed as pending, not downloadable', async () => {
    prisma.enrollment.findMany.mockResolvedValue([]);
    prisma.certificate.findMany.mockResolvedValue([{
        ...courseCertificate,
        enrollment: { ...courseCertificate.enrollment, courses: { title: 'PDPA ภาคปฏิบัติ', questionnaire: { id: 9n, enabled: true, requiredForCertificate: true, deletedAt: null } } },
    }]);
    const body = await (await GET(new Request('http://localhost/api/certificates'))).json();
    expect(body).toEqual([{ id: null, courseName: 'PDPA ภาคปฏิบัติ', courseId: 53, userId: 7, status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED' }]);
});

test('a learner cannot list another user certificates', async () => {
    const { resolveUserId } = jest.requireMock('@/lib/server/enterprise-context');
    resolveUserId.mockResolvedValue(8);
    const response = await GET(new Request('http://localhost/api/certificates?userId=8'));
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
    expect(prisma.certificate.findMany).not.toHaveBeenCalled();
});

test('certificate requests expose only the caller’s requested state and course label', async () => {
    prisma.enrollment.findMany.mockResolvedValue([]);
    prisma.certificateRequest.findMany.mockResolvedValue([
        { status: 'pending', createdAt: new Date('2026-11-14T01:00:00Z'), decisionReason: null, enrollment: { courseId: 53n, courses: { title: 'รออนุมัติ' } } },
        { status: 'rejected', createdAt: new Date('2026-11-13T01:00:00Z'), decisionReason: 'เอกสารไม่ครบ', enrollment: { courseId: 54n, courses: { title: 'ถูกปฏิเสธ' } } },
    ]);
    const body = await (await GET(new Request('http://localhost/api/certificates'))).json();
    expect(body).toEqual([
        { status: 'pending', reasonCode: 'APPROVAL_REQUIRED', courseId: 53, courseName: 'รออนุมัติ', requestedAt: '2026-11-14T01:00:00.000Z' },
        { status: 'rejected', reasonCode: 'APPROVAL_REJECTED', courseId: 54, courseName: 'ถูกปฏิเสธ', reason: 'เอกสารไม่ครบ' },
    ]);
    const query = prisma.certificateRequest.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ status: { in: ['pending', 'rejected'] }, enrollment: { userId: 7, organization_id: 1 } });
    expect(JSON.stringify(query.select)).not.toMatch(/decidedBy|userId|email|password|profile/i);
});

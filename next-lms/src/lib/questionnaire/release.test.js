/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { enrollment: { findUnique: jest.fn() }, $transaction: jest.fn(async (work) => work({})) } }));
jest.mock('@/lib/course-authoring/certificates', () => ({ requestCourseCertificate: jest.fn(), issueLegacyAutoCertificate: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));

import prisma from '@/lib/prisma';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { releaseCertificateAfterQuestionnaire } from './release';

const row = (courses) => ({ id: 50n, courseId: 10n, userId: 7n, status: 'completed', courses: { sections: [{ id: 1n }], ...courses } });

beforeEach(() => jest.clearAllMocks());

test('authoring courses release through requestCourseCertificate', async () => {
    prisma.enrollment.findUnique.mockResolvedValue(row({ authoringType: 'CLASSROOM', authoringCertificate: 'issue' }));
    requestCourseCertificate.mockResolvedValue({ issued: true });
    await expect(releaseCertificateAfterQuestionnaire({ enrollmentId: 50n, courseId: 10n })).resolves.toBe(true);
    expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
});

test('legacy auto-certificate courses release through the gated legacy issuer', async () => {
    prisma.enrollment.findUnique.mockResolvedValue(row({ authoringType: null, authoringCertificate: null, hasCertificate: true, certificateMode: 'auto' }));
    requestCourseCertificate.mockResolvedValue({ skipped: true });
    issueLegacyAutoCertificate.mockResolvedValue({ issued: true });
    await expect(releaseCertificateAfterQuestionnaire({ enrollmentId: 50n, courseId: 10n })).resolves.toBe(true);
    expect(issueLegacyAutoCertificate).toHaveBeenCalledTimes(1);
});

test('legacy manual or no-certificate courses issue nothing; an unfinished enrolment releases nothing', async () => {
    prisma.enrollment.findUnique.mockResolvedValue(row({ authoringType: null, authoringCertificate: null, hasCertificate: true, certificateMode: 'manual' }));
    requestCourseCertificate.mockResolvedValue({ skipped: true });
    await expect(releaseCertificateAfterQuestionnaire({ enrollmentId: 50n, courseId: 10n })).resolves.toBe(false);
    expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
    prisma.enrollment.findUnique.mockResolvedValue({ ...row({}), status: 'in_progress' });
    await expect(releaseCertificateAfterQuestionnaire({ enrollmentId: 50n, courseId: 10n })).resolves.toBe(false);
});

test('the enrolment read loads no password or token fields', async () => {
    prisma.enrollment.findUnique.mockResolvedValue(null);
    await releaseCertificateAfterQuestionnaire({ enrollmentId: 50n, courseId: 10n });
    expect(JSON.stringify(prisma.enrollment.findUnique.mock.calls[0][0].include)).not.toMatch(/password|token|include":\{"users/i);
});

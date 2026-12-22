/** @jest-environment node */
jest.mock('@/lib/prisma', () => {
    const db = { section: { findMany: jest.fn(async () => []) }, learningProgress: { count: jest.fn(async () => 0) }, enrollment: { update: jest.fn(), findUnique: jest.fn(async () => null) }, user: { findUnique: jest.fn(async () => ({ id: 7, username: 'u', profile: { firstName: 'มานี', lastName: null } })) } };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn(), createAdminNotification: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
jest.mock('@/lib/server/section-runtime', () => ({ resolveEffectiveCertificateConfig: jest.fn() }));
jest.mock('@/lib/media/completion', () => ({ mediaPlayerCompleted: jest.fn(async () => true) }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn(async () => ({ issued: true })), requestCourseCertificate: jest.fn() }));

import prisma from '@/lib/prisma';
import { createAdminNotification, createNotification } from '@/lib/server/notifications';
import { resolveEffectiveCertificateConfig } from '@/lib/server/section-runtime';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
import { applyQuizResult } from './quiz-completion';

const quiz = { sectionId: 1, course: { id: 50, title: 'คอร์ส', organization_id: 1, hasCertificate: true, certificateMode: 'auto' } };
const enrollment = { id: 100, status: 'in_progress', completedAt: null };

beforeEach(() => jest.clearAllMocks());

test('a failed attempt changes nothing', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    expect(await applyQuizResult({ quiz, enrollment, userId: 7, passed: false })).toEqual({ required: true, mode: 'auto', status: 'NONE' });
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
});

test('a pass completes the enrolment, issues path + auto certificates and notifies once', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('ISSUED');
    expect(prisma.enrollment.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 100 }, data: expect.objectContaining({ status: 'completed', progressPercent: 100 }) }));
    expect(issueCompletedPathCertificates).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, recipientName: 'มานี' }));
    expect(issueLegacyAutoCertificate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 100, courseId: 50, userId: 7 }), null);
    expect(createNotification).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(prisma.user.findUnique.mock.calls[0][0])).not.toMatch(/passwordHash|include/);
});

test('manual mode asks admins once; an already completed enrolment is not re-announced', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'manual' });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('PENDING_APPROVAL');
    expect(createAdminNotification).toHaveBeenCalledTimes(1);
    jest.clearAllMocks();
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'manual' });
    await applyQuizResult({ quiz, enrollment: { ...enrollment, status: 'completed' }, userId: 7, passed: true });
    expect(createAdminNotification).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
});

test('a certificate held by the required questionnaire is not announced as issued', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    issueLegacyAutoCertificate.mockResolvedValueOnce({ pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED', issued: false });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('QUESTIONNAIRE_REQUIRED');
    expect(createNotification).toHaveBeenCalledTimes(1); // course completed only, no CERTIFICATE_ISSUED
    expect(createNotification.mock.calls[0][0].type).toBe('COURSE_COMPLETED');
});

// P7-BUG-004: an authored course's certificate comes from the authoring model
// (round over course), never from the legacy has_certificate/certificate_mode.
describe('authored courses (authoringCertificate)', () => {
    const authored = (course = {}, round = null) => prisma.enrollment.findUnique.mockResolvedValue({
        id: 100, userId: 7, courseId: 50,
        courses: { id: 50, authoringType: 'MEDIA', authoringCertificate: 'issue', autoApproveCertificate: true, hasCertificate: false, certificateMode: 'none', questionnaireId: null, ...course },
        cohorts: round,
    });

    test('issue + auto-approve issues on completion although the legacy columns say none', async () => {
        authored();
        requestCourseCertificate.mockResolvedValueOnce({ certificate: { id: 1 }, issued: true });
        const state = await applyQuizResult({ quiz, enrollment, userId: 7, passed: true });
        expect(state).toEqual({ required: true, mode: 'auto', status: 'ISSUED' });
        expect(resolveEffectiveCertificateConfig).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(requestCourseCertificate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 100, userId: 7, courseId: 50, organization_users: { users: expect.objectContaining({ id: 7 }) } }));
        expect(createNotification.mock.calls.map(([n]) => n.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
        // The governing read is an allowlist (no user rows, no secrets).
        expect(JSON.stringify(prisma.enrollment.findUnique.mock.calls[0][0])).not.toMatch(/password|token|include/i);
    });

    test('without auto-approve the request waits in the approval queue and admins are told once', async () => {
        authored({ autoApproveCertificate: false });
        requestCourseCertificate.mockResolvedValueOnce({ request: { id: 9, status: 'pending' }, issued: false });
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('PENDING_APPROVAL');
        expect(createAdminNotification).toHaveBeenCalledTimes(1);
    });

    test('the questionnaire gate holds it; a rejected request is reported, not reopened', async () => {
        authored();
        requestCourseCertificate.mockResolvedValueOnce({ pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED' });
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('QUESTIONNAIRE_REQUIRED');
        authored({ autoApproveCertificate: false });
        requestCourseCertificate.mockResolvedValueOnce({ request: { id: 9, status: 'rejected' }, issued: false });
        expect((await applyQuizResult({ quiz, enrollment: { ...enrollment, status: 'completed' }, userId: 7, passed: true })).status).toBe('REJECTED');
    });

    test('the round overrides the course; none and EXAM issue nothing', async () => {
        authored({}, { authoringCertificate: 'none', autoApproveCertificate: null });
        expect(await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).toEqual({ required: false, mode: 'none', status: 'NONE' });
        authored({ authoringType: 'EXAM' });
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('NONE');
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });
});

// Security review M5: a pass alone does not complete a course with unfinished content.
describe('M5: content before completion', () => {
    const { mediaPlayerCompleted } = require('@/lib/media/completion');
    beforeEach(() => prisma.enrollment.findUnique.mockResolvedValue(null)); // legacy course

    test('a pass with an unfinished section leaves the enrolment open and issues nothing', async () => {
        resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
        prisma.section.findMany.mockResolvedValueOnce([{ id: 1, sectionType: 'lesson' }, { id: 2, sectionType: 'quiz' }, { id: 3, sectionType: 'lesson' }]);
        prisma.learningProgress.count.mockResolvedValueOnce(1);
        const state = await applyQuizResult({ quiz, enrollment, userId: 7, passed: true });
        expect(state).toMatchObject({ status: 'NONE', reasonCode: 'CONTENT_INCOMPLETE' });
        expect(prisma.learningProgress.count.mock.calls[0][0].where).toEqual({ enrollmentId: 100, sectionId: { in: [1, 3] }, status: 'completed' });
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(createNotification).not.toHaveBeenCalled();
    });

    test('a pass completes once every trackable section is done', async () => {
        resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
        prisma.section.findMany.mockResolvedValueOnce([{ id: 1, sectionType: 'lesson' }, { id: 2, sectionType: 'quiz' }]);
        prisma.learningProgress.count.mockResolvedValueOnce(1);
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('ISSUED');
        expect(prisma.enrollment.update).toHaveBeenCalled();
    });

    test('unwatched clips of a media-bound course also block; an EXAM course completes on the pass', async () => {
        prisma.enrollment.findUnique.mockResolvedValue({ id: 100, userId: 7, courseId: 50, courses: { id: 50, authoringType: 'MEDIA', authoringCertificate: 'none', mediaCourseId: 4 }, cohorts: null });
        mediaPlayerCompleted.mockResolvedValueOnce(false);
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).reasonCode).toBe('CONTENT_INCOMPLETE');
        prisma.enrollment.findUnique.mockResolvedValue({ id: 100, userId: 7, courseId: 50, courses: { id: 50, authoringType: 'EXAM', authoringCertificate: 'none' }, cohorts: null });
        prisma.section.findMany.mockResolvedValueOnce([{ id: 1, sectionType: 'lesson' }]);
        await applyQuizResult({ quiz, enrollment, userId: 7, passed: true });
        expect(prisma.enrollment.update).toHaveBeenCalledTimes(1);
    });
});

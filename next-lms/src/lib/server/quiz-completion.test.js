/** @jest-environment node */
jest.mock('@/lib/prisma', () => {
    const db = { section: { findMany: jest.fn(async () => []) }, learningProgress: { count: jest.fn(async () => 0) }, enrollment: { update: jest.fn(), findUnique: jest.fn(async () => null) }, user: { findUnique: jest.fn(async () => ({ id: 7, username: 'u', profile: { firstName: 'มานี', lastName: null } })) }, notifications: { create: jest.fn() }, userRole: { findMany: jest.fn(async () => [{ userId: 8 }, { userId: 8 }, { userId: 9 }]) }, $queryRaw: jest.fn() };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
jest.mock('@/lib/server/section-runtime', () => ({ resolveEffectiveCertificateConfig: jest.fn() }));
jest.mock('@/lib/media/completion', () => ({ mediaPlayerCompleted: jest.fn(async () => true) }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn(async () => ({ issued: true })), requestCourseCertificate: jest.fn() }));

import prisma from '@/lib/prisma';
import { resolveEffectiveCertificateConfig } from '@/lib/server/section-runtime';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
import { applyQuizResult, withQuizCompletionTransaction } from './quiz-completion';

const quiz = { sectionId: 1, course: { id: 50, title: 'คอร์ส', organization_id: 1, hasCertificate: true, certificateMode: 'auto' } };
const enrollment = { id: 100, status: 'in_progress', completedAt: null };

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([{ ...enrollment, progressPercent: 0 }]);
    prisma.enrollment.findUnique.mockReset().mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, cohorts: null, courses: { compatAutoApprove: true } } : null);
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
});

test.each([
    ['suspended', { status: 'suspended' }, {}, 'NOT_ACTIVE'],
    ['cancelled', { status: 'cancelled' }, {}, 'NOT_ACTIVE'],
    ['learning window ended', {}, { learningEndAt: new Date(0) }, 'LEARN_WINDOW_EXPIRED'],
    ['round window ended', {}, { cohorts: { end_at: new Date(0) } }, 'LEARN_WINDOW_EXPIRED'],
    ['pending legacy approval', { status: 'enrolled' }, { courses: { compatAutoApprove: false } }, 'PENDING_APPROVAL'],
])('a stale eligible enrollment cannot complete when locked access is %s', async (_label, current, fields, code) => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    prisma.$queryRaw.mockResolvedValue([{ ...enrollment, progressPercent: 0, ...current }]);
    prisma.enrollment.findUnique.mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, ...fields } : null);
    await expect(applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).rejects.toMatchObject({ code, status: 403, message: expect.stringMatching(/[\u0E00-\u0E7F]/) });
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
    expect(issueCompletedPathCertificates).not.toHaveBeenCalled();
    expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
    expect(requestCourseCertificate).not.toHaveBeenCalled();
    expect(prisma.notifications.create).not.toHaveBeenCalled();
});

test('completion rechecks a learning deadline crossed while grading under the lock', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 0, 1) });
    try {
        resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
        const learningEndAt = new Date(Date.now() + 1000);
        prisma.enrollment.findUnique.mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, learningEndAt } : null);
        const args = { quiz, enrollment, userId: 7, passed: true };
        await expect(withQuizCompletionTransaction(args, (transaction) => {
            jest.setSystemTime(learningEndAt.getTime() + 1);
            return applyQuizResult(args, transaction);
        })).rejects.toMatchObject({ code: 'LEARN_WINDOW_EXPIRED', status: 403 });
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(prisma.notifications.create).not.toHaveBeenCalled();
    } finally {
        jest.useRealTimers();
    }
});

test('a completed enrollment keeps its existing certificate after the learning window ends', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    prisma.$queryRaw.mockResolvedValue([{ status: 'completed', completedAt: new Date(), progressPercent: 100 }]);
    prisma.enrollment.findUnique.mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, learningEndAt: new Date(0) } : null);
    issueLegacyAutoCertificate.mockResolvedValueOnce({ issued: false, certificate: { id: 9 } });
    expect(await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).toEqual({ required: true, mode: 'auto', status: 'ISSUED' });
    expect(issueLegacyAutoCertificate).toHaveBeenCalledTimes(1);
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
    expect(prisma.notifications.create).not.toHaveBeenCalled();
});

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
    expect(prisma.notifications.create).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(prisma.user.findUnique.mock.calls[0][0])).not.toMatch(/passwordHash|include/);
});

test('manual mode asks admins once; an already completed enrolment is not re-announced', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'manual' });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('PENDING_APPROVAL');
    expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_APPROVAL_REQUESTED']);
    expect(prisma.notifications.create.mock.calls[1][0].data.notification_recipients.create.map((row) => row.user_id)).toEqual([8, 9]);
    jest.clearAllMocks();
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'manual' });
    prisma.$queryRaw.mockResolvedValueOnce([{ status: 'completed', completedAt: new Date(), progressPercent: 100 }]);
    await applyQuizResult({ quiz, enrollment: { ...enrollment, status: 'completed' }, userId: 7, passed: true });
    expect(prisma.notifications.create).not.toHaveBeenCalled();
});

test('a certificate held by the required questionnaire is not announced as issued', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    issueLegacyAutoCertificate.mockResolvedValueOnce({ pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED', issued: false });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('QUESTIONNAIRE_REQUIRED');
    expect(prisma.notifications.create).toHaveBeenCalledTimes(1); // course completed only, no CERTIFICATE_ISSUED
    expect(prisma.notifications.create.mock.calls[0][0].data.type).toBe('COURSE_COMPLETED');
});

test('N2: a stale completion caller reads the committed enrollment and records no duplicate events', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    const completedAt = new Date();
    prisma.$queryRaw.mockResolvedValueOnce([{ ...enrollment, progressPercent: 0 }])
        .mockResolvedValueOnce([{ status: 'completed', completedAt, progressPercent: 100 }]);
    issueLegacyAutoCertificate.mockResolvedValueOnce({ issued: true }).mockResolvedValueOnce({ issued: false, certificate: { id: 9 } });
    const args = { quiz, enrollment, userId: 7, passed: true };
    expect((await applyQuizResult(args)).status).toBe('ISSUED');
    expect((await applyQuizResult(args)).status).toBe('ISSUED');
    expect(prisma.$transaction.mock.calls.map(([, options]) => options)).toEqual([
        { isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 2_000 },
        { isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 2_000 },
    ]);
    expect(prisma.$queryRaw.mock.calls.every(([strings]) => strings.join('?').includes('FOR UPDATE'))).toBe(true);
    expect(prisma.enrollment.update).toHaveBeenCalledTimes(1);
    expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
    expect(prisma.notifications.create.mock.calls[0][0].data).toMatchObject({
        payload_json: { kind: 'course_completed', enrollmentId: 100, courseId: 50, severity: 'info', category: 'COURSE' },
        notification_recipients: { create: [{ user_id: 7, delivered_at: expect.any(Date) }] },
    });
});

test('N2: retries a deadlocked completion transaction before recording either event', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    issueLegacyAutoCertificate.mockRejectedValueOnce(Object.assign(new Error('write conflict'), { code: 'P2034' }))
        .mockResolvedValueOnce({ issued: true });
    expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('ISSUED');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
});

test('the caller transaction owns attempt, completion, certificate and both notifications', async () => {
    resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
    const committed = { attempts: [], certificates: [], notifications: [], enrollment: { ...enrollment, progressPercent: 0 } };
    let failNotification = true;
    prisma.$transaction.mockImplementation(async (work) => {
        const staged = structuredClone(committed);
        const tx = {
            $queryRaw: async () => [staged.enrollment],
            quizAttempt: { create: async ({ data }) => staged.attempts.push(data) },
            enrollment: {
                findUnique: async () => ({ ...staged.enrollment, courseId: 50, cohorts: null, courses: { compatAutoApprove: true } }),
                update: async ({ data }) => Object.assign(staged.enrollment, data),
            },
            section: prisma.section,
            user: prisma.user,
            notifications: { create: async ({ data }) => {
                if (failNotification && data.type === 'CERTIFICATE_ISSUED') throw Object.assign(new Error('fixture contention'), { code: 'PROGRESS_BUSY' });
                staged.notifications.push(data);
            } },
            // Expose only the certificate state belonging to this transaction.
            certificates: staged.certificates,
        };
        const result = await work(tx);
        Object.assign(committed, staged);
        return result;
    });
    issueLegacyAutoCertificate.mockImplementation(async (tx) => {
        if (tx.certificates.length) return { issued: false, certificate: tx.certificates[0] };
        const certificate = { enrollmentId: enrollment.id };
        tx.certificates.push(certificate);
        return { issued: true, certificate };
    });
    const args = { quiz, enrollment, userId: 7, passed: true };
    const submit = () => withQuizCompletionTransaction(args, async (transaction) => {
        await transaction.tx.quizAttempt.create({ data: { enrollmentId: enrollment.id, passed: true } });
        return applyQuizResult(args, transaction);
    });
    try {
        await expect(submit()).rejects.toMatchObject({ code: 'PROGRESS_BUSY' });
        expect(committed.attempts).toHaveLength(0);
        expect(committed.certificates).toHaveLength(0);
        expect(committed.notifications).toHaveLength(0);
        expect(committed.enrollment.status).toBe('in_progress');
        failNotification = false;
        expect((await submit()).status).toBe('ISSUED');
        expect(committed.attempts).toHaveLength(1);
        expect(committed.certificates).toHaveLength(1);
        expect(committed.notifications.map((n) => n.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
        expect(committed.enrollment.status).toBe('completed');
        expect((await applyQuizResult(args)).status).toBe('ISSUED');
        expect(committed.certificates).toHaveLength(1);
        expect(committed.notifications).toHaveLength(2);
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(prisma.notifications.create).not.toHaveBeenCalled();
    } finally {
        issueLegacyAutoCertificate.mockReset().mockResolvedValue({ issued: true });
    }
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
        expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
        // The governing read is an allowlist (no user rows, no secrets).
        expect(JSON.stringify(prisma.enrollment.findUnique.mock.calls[0][0])).not.toMatch(/password|token|include/i);
    });

    test('without auto-approve the request waits in the approval queue and admins are told once', async () => {
        authored({ autoApproveCertificate: false });
        requestCourseCertificate.mockResolvedValueOnce({ request: { id: 9, status: 'pending' }, issued: false });
        expect((await applyQuizResult({ quiz, enrollment, userId: 7, passed: true })).status).toBe('PENDING_APPROVAL');
        expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_APPROVAL_REQUESTED']);
        expect(prisma.notifications.create.mock.calls[1][0].data.notification_recipients.create.map((row) => row.user_id)).toEqual([8, 9]);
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
    // The default governing read in beforeEach supplies a legacy course.

    test('a pass with an unfinished section leaves the enrolment open and issues nothing', async () => {
        resolveEffectiveCertificateConfig.mockReturnValue({ required: true, mode: 'auto' });
        prisma.section.findMany.mockResolvedValueOnce([{ id: 1, sectionType: 'lesson' }, { id: 2, sectionType: 'quiz' }, { id: 3, sectionType: 'lesson' }]);
        prisma.learningProgress.count.mockResolvedValueOnce(1);
        const state = await applyQuizResult({ quiz, enrollment, userId: 7, passed: true });
        expect(state).toMatchObject({ status: 'NONE', reasonCode: 'CONTENT_INCOMPLETE' });
        expect(prisma.learningProgress.count.mock.calls[0][0].where).toEqual({ enrollmentId: 100, sectionId: { in: [1, 3] }, status: 'completed' });
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(prisma.notifications.create).not.toHaveBeenCalled();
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

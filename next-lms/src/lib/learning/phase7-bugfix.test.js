/** @jest-environment node */
// P7-BUG-004: every section-driven completion path (document, book, lesson
// package; all through recomputeLegacyCourse -> applyQuizResult) issues the
// certificate an AUTHORED course asks for. P7-BUG-003: a pending enrolment
// answers PENDING_APPROVAL, not NOT_ENROLLED.
jest.mock('@/lib/prisma', () => {
    const db = {
        section: { findMany: jest.fn() },
        quiz: { count: jest.fn(async () => 0) },
        course: { findUnique: jest.fn() },
        enrollment: { update: jest.fn(async () => ({})), findUnique: jest.fn(), findFirst: jest.fn() },
        user: { findUnique: jest.fn(async () => ({ id: 7, username: 'qa-bf-learner', email: 'qa-bf@example.test', profile: { firstName: 'มานี', lastName: null } })) },
        learningProgress: { count: jest.fn(async ({ where }) => where.sectionId.in.length) },
        quizAttempt: { count: jest.fn(async () => 0) },
        notifications: { create: jest.fn() },
        $queryRaw: jest.fn(),
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn(), createAdminNotification: jest.fn() }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
}));
jest.mock('@/lib/course-authoring/certificates', () => ({
    requestCourseCertificate: jest.fn(async () => ({ certificate: { id: 1, status: 'issued' }, issued: true })),
    issueLegacyAutoCertificate: jest.fn(async () => ({ issued: true })),
}));

import prisma from '@/lib/prisma';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { findSectionEnrollment, recomputeLegacyCourse } from './section-progress';

const AUTHORED_COURSE = { id: 50, title: 'qa-bf course', organization_id: 1, mediaCourseId: null, hasCertificate: false, certificateMode: 'none' };
const GOVERNING = {
    id: 100, userId: 7, courseId: 50,
    courses: { id: 50, authoringType: 'CLASSROOM', authoringCertificate: 'issue', autoApproveCertificate: true, hasCertificate: false, certificateMode: 'none', questionnaireId: null, questionnaire: null },
    cohorts: { authoringCertificate: null, autoApproveCertificate: null },
};
const enrollment = { id: 100, userId: 7, courseId: 50, status: 'in_progress', progressPercent: 0, startedAt: new Date(), completedAt: null };

const SECTIONS = {
    document: { id: 1, sectionType: 'lesson', lessonPackageId: null, bookId: null, book: null, asset: { assetType: 'document', metadataJson: {} } },
    book: { id: 2, sectionType: 'lesson', lessonPackageId: null, bookId: 9, book: { pageCount: 3 }, asset: null },
    package: { id: 3, sectionType: 'lesson', lessonPackageId: 5, bookId: null, book: null, asset: null },
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.course.findUnique.mockResolvedValue(AUTHORED_COURSE);
    prisma.enrollment.findUnique.mockResolvedValue(GOVERNING);
});

describe.each(Object.keys(SECTIONS))('P7-BUG-004: a completed %s section', (kind) => {
    test('completes the authored course and issues its certificate', async () => {
        const section = SECTIONS[kind];
        prisma.section.findMany.mockResolvedValue([section]);
        prisma.$queryRaw.mockImplementation(async (strings) => strings.join('?').includes('FOR UPDATE') ? [enrollment] : [{ sectionId: section.id, status: 'completed', watchedSeconds: 31, trackedDurationSec: null }]);
        const result = await recomputeLegacyCourse({ enrollment, courseId: 50, userId: 7 });
        expect(result).toMatchObject({ completed: true, progressPercent: 100, certificate: { required: true, mode: 'auto', status: 'ISSUED' } });
        expect(requestCourseCertificate).toHaveBeenCalledTimes(1);
        expect(requestCourseCertificate.mock.calls[0][1]).toMatchObject({ id: 100, courseId: 50, courses: { authoringCertificate: 'issue' } });
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(prisma.notifications.create.mock.calls.map(([n]) => n.data.type)).toContain('CERTIFICATE_ISSUED');
    });
});

test('P7-BUG-004: an unfinished section issues nothing', async () => {
    prisma.section.findMany.mockResolvedValue([SECTIONS.document, SECTIONS.book]);
    prisma.$queryRaw.mockResolvedValue([{ sectionId: 1, status: 'completed', watchedSeconds: 31, trackedDurationSec: null }]);
    const result = await recomputeLegacyCourse({ enrollment, courseId: 50, userId: 7 });
    expect(result.completed).toBe(false);
    expect(requestCourseCertificate).not.toHaveBeenCalled();
});

describe('P7-BUG-003: findSectionEnrollment', () => {
    test('a pending request answers PENDING_APPROVAL', async () => {
        prisma.enrollment.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 5 });
        await expect(findSectionEnrollment({ userId: 7, courseId: 50 })).resolves.toEqual({ allowed: false, reason: 'PENDING_APPROVAL', enrollment: null });
        expect(prisma.enrollment.findFirst.mock.calls[1][0]).toEqual({ where: { userId: 7, courseId: 50, status: 'pending' }, select: { id: true } });
    });

    test('no enrolment at all stays NOT_ENROLLED; an active one is allowed', async () => {
        prisma.enrollment.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
        await expect(findSectionEnrollment({ userId: 7, courseId: 50 })).resolves.toMatchObject({ allowed: false, reason: 'NOT_ENROLLED' });
        prisma.enrollment.findFirst.mockResolvedValueOnce({ ...enrollment, learningStartAt: null, learningEndAt: null, cohorts: null });
        await expect(findSectionEnrollment({ userId: 7, courseId: 50 })).resolves.toMatchObject({ allowed: true, reason: null });
    });
});

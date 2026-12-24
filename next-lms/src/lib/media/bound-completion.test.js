/** @jest-environment node */
// A media-bound course completes only when the clips AND every other
// trackable section (lesson package, book, ...) are done, and a published quiz
// completes it through the quiz (same rule as recomputeLegacyCourse).
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { section: { findMany: jest.fn() }, quiz: { count: jest.fn() }, course: { findUnique: jest.fn() }, enrollment: { findFirst: jest.fn(), update: jest.fn() }, mediaCourse: { findUnique: jest.fn() }, mediaProgress: { findMany: jest.fn() }, $queryRaw: jest.fn() } }));
jest.mock('@/lib/course-authoring/certificates', () => ({ requestCourseCertificate: jest.fn(), issueLegacyAutoCertificate: jest.fn(async () => ({ issued: true })) }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })), getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
jest.mock('@/lib/server/quiz-completion', () => ({ applyQuizResult: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { getSectionCompatMaps } from '@/lib/server/compat-db';
import { applyQuizResult } from '@/lib/server/quiz-completion';
import { completeBoundCourse, mediaPlayerCompleted } from './completion';
import { mediaProjectionSection } from './progress';
import { recomputeLegacyCourse } from '@/lib/learning/section-progress';

const player = { id: 11, sectionType: 'lesson', lessonPackageId: null, bookId: null };
const pkg = { id: 12, sectionType: 'lesson', lessonPackageId: 5, bookId: null };
const book = { id: 13, sectionType: 'lesson', lessonPackageId: null, bookId: 7 };
const AUTHORED = { authoringType: 'MEDIA', authoringCertificate: 'issue', autoApproveCertificate: true };
const open = { id: 21, courseId: 9, userId: 5, organization_id: 1, status: 'in_progress', courses: AUTHORED, cohorts: null };

function tx({ sections = [player], quizzes = 0, done = 0, enrollment = open, current = enrollment, passed = 0 } = {}) {
    return {
        $queryRaw: jest.fn(async () => current ? [current] : []),
        enrollment: {
            findFirst: jest.fn(async () => enrollment),
            findUnique: jest.fn(async () => ({ ...enrollment, courses: { ...enrollment.courses, mediaCourseId: 2 } })),
            update: jest.fn(async ({ where, data }) => ({ id: where.id, ...data })),
        },
        section: { findMany: jest.fn().mockResolvedValue(sections) },
        quiz: { count: jest.fn().mockResolvedValue(quizzes) },
        quizAttempt: { count: jest.fn().mockResolvedValue(passed) },
        learningProgress: { count: jest.fn().mockResolvedValue(done) },
        notifications: { create: jest.fn() },
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    prisma.enrollment.findFirst.mockResolvedValue(open);
});

describe('mediaProjectionSection', () => {
    test('skips quiz, package and book sections', () => {
        expect(mediaProjectionSection([{ id: 1, sectionType: 'quiz' }, pkg, book, player])).toBe(player);
        expect(mediaProjectionSection([pkg, book])).toBeNull();
        expect(mediaProjectionSection([])).toBeNull();
    });
});

describe('completeBoundCourse', () => {
    test.each([
        ['pending legacy approval', { status: 'enrolled', startedAt: null }],
        ['future start', { status: 'in_progress', learningStartAt: new Date('2099-01-01') }],
        ['expired window', { status: 'in_progress', learningEndAt: new Date(0) }],
    ])('a staff preview cannot complete an enrollment with %s', async (_label, enrollment) => {
        const db = tx({ enrollment: { ...open, ...enrollment, courses: { ...AUTHORED, compatAutoApprove: false } } });
        await expect(completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).resolves.toBeNull();
        expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
        expect(db.$queryRaw).not.toHaveBeenCalled();
        expect(db.enrollment.update).not.toHaveBeenCalled();
    });

    test.each([
        { status: 'suspended' },
        { status: 'completed', completedAt: new Date(1000) },
        { status: 'in_progress', learningEndAt: new Date(0) },
    ])('rechecks access and the completion winner under the lock (%j)', async (current) => {
        const db = tx({ current });
        await expect(completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).resolves.toBeNull();
        expect(db.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
        expect(db.enrollment.update).not.toHaveBeenCalled();
        expect(db.notifications.create).not.toHaveBeenCalled();
    });

    test('preserves the original completion date when repairing the enrollment status', async () => {
        const completedAt = new Date(1000);
        const db = tx({ current: { ...open, completedAt } });
        const result = await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db);
        expect(result.completedAt).toBe(completedAt);
        expect(db.notifications.create).not.toHaveBeenCalled();
    });

    test('clips alone complete a course whose only trackable section is the player', async () => {
        const db = tx();
        const result = await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db);
        expect(result).toMatchObject({ status: 'completed' });
        expect(db.learningProgress.count).not.toHaveBeenCalled();
        expect(requestCourseCertificate).toHaveBeenCalledTimes(1);
        expect(db.notifications.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'COURSE_COMPLETED' }) }));
    });

    test.each([
        ['an unfinished lesson package', [player, pkg], 0],
        ['an unfinished book', [player, book], 0],
        ['one of two other sections unfinished', [player, pkg, book], 1],
        ['a package with no player section at all', [pkg], 0],
    ])('clips alone do NOT complete the course with %s', async (_label, sections, done) => {
        const db = tx({ sections, done });
        expect(await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).toBeNull();
        expect(db.enrollment.update).not.toHaveBeenCalled();
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });

    test('it completes once every other trackable section is completed', async () => {
        const db = tx({ sections: [player, pkg, book], done: 2 });
        expect(await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).toMatchObject({ status: 'completed' });
        expect(db.learningProgress.count).toHaveBeenCalledWith({ where: { enrollmentId: 21, sectionId: { in: [12, 13] }, status: 'completed' } });
    });

    test.each([['a published quiz', [player], 1], ['a quiz section', [player, { id: 14, sectionType: 'quiz' }], 0]])('%s leaves completion to the quiz', async (_label, sections, quizzes) => {
        const db = tx({ sections, quizzes });
        expect(await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).toBeNull();
        expect(db.enrollment.update).not.toHaveBeenCalled();
    });

    // Security review M5: a quiz passed before the clips were finished completes the course now.
    test('with a passed quiz, finishing the clips completes the course', async () => {
        const db = tx({ sections: [player, { id: 14, sectionType: 'quiz' }], quizzes: 1, passed: 1 });
        expect(await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db)).toMatchObject({ status: 'completed' });
        expect(db.quizAttempt.count).toHaveBeenCalledWith({ where: { enrollmentId: 21, passed: true, quizzes: { courseId: 9, status: 'published' } } });
    });


});

// P7-BUG-004: the media path uses the same certificate decision as the others.
describe('completeBoundCourse certificate decision', () => {
    test('an authored course issues through the round rules (legacy columns ignored)', async () => {
        const db = tx({ enrollment: { ...open, courses: { ...AUTHORED, hasCertificate: false, certificateMode: 'none' } } });
        await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db);
        expect(requestCourseCertificate).toHaveBeenCalledWith(db, expect.objectContaining({ id: 21, status: 'completed' }));
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
    });

    test('a round that says none issues nothing', async () => {
        const db = tx({ enrollment: { ...open, cohorts: { authoringCertificate: 'none' } } });
        await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db);
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });

    test('a legacy auto-certificate course now issues on media completion too', async () => {
        const db = tx({ enrollment: { ...open, courses: { authoringType: null, authoringCertificate: null, hasCertificate: true, certificateMode: 'auto' } } });
        await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, db);
        expect(getSectionCompatMaps).toHaveBeenCalledWith([11], db);
        expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).toHaveBeenCalledWith(db, expect.objectContaining({ id: 21 }), null);
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });
});

describe('recomputeLegacyCourse on a media-bound course', () => {
    const enrollment = { id: 21, status: 'in_progress', progressPercent: 50, startedAt: new Date() };
    beforeEach(() => {
        prisma.section.findMany.mockResolvedValue([pkg]);
        prisma.quiz.count.mockResolvedValue(0);
        prisma.course.findUnique.mockResolvedValue({ id: 9, title: 'Media', hasCertificate: false, certificateMode: null, organization_id: 1, mediaCourseId: 2 });
        prisma.$queryRaw.mockResolvedValue([{ sectionId: 12, status: 'completed', watchedSeconds: 0, trackedDurationSec: null }]);
        prisma.mediaCourse.findUnique.mockResolvedValue({ completionMode: 'ALL_ITEMS', completionPercent: null, items: [{ mediaItemId: 4 }, { mediaItemId: 6 }] });
    });

    test('a finished package does not complete the course while clips are unwatched', async () => {
        prisma.mediaProgress.findMany.mockResolvedValue([{ mediaItemId: 4, completed: true }]);
        const result = await recomputeLegacyCourse({ enrollment, courseId: 9, userId: 5 });
        expect(result.completed).toBe(false);
        expect(applyQuizResult).not.toHaveBeenCalled();
    });

    test('it completes once the clips meet the media course rule too', async () => {
        prisma.mediaProgress.findMany.mockResolvedValue([{ mediaItemId: 4, completed: true }, { mediaItemId: 6, completed: true }]);
        const result = await recomputeLegacyCourse({ enrollment, courseId: 9, userId: 5 });
        expect(result.completed).toBe(true);
        expect(applyQuizResult).toHaveBeenCalledTimes(1);
    });

    test('mediaPlayerCompleted is false for an unknown media course', async () => {
        prisma.mediaCourse.findUnique.mockResolvedValueOnce(null);
        prisma.mediaProgress.findMany.mockResolvedValueOnce([]);
        expect(await mediaPlayerCompleted({ userId: 5, mediaCourseId: 99 })).toBe(false);
    });
});

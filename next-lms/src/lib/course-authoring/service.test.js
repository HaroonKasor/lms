jest.mock('@/lib/server/enrollment-rules', () => ({ findMissingPrerequisites: jest.fn(async () => []) }));
jest.mock('@/lib/server/user-group-membership-db', () => ({ getUserGroupMapByUserIds: jest.fn(async () => new Map()) }));
jest.mock('@/lib/server/group-directory-db', () => ({ getGroupCodesByIdsFromDb: jest.fn(async () => new Map()) }));

import {
    assertNoEnrollments,
    canManageCourse,
    listAuthoringRoundChoices,
    prepareCourseData,
    prepareRoundData,
    resetRoundExamResult,
} from './service';

const course = {
    authoringType: 'EXAM',
    authoringStatus: 'active',
    authoringVisibility: 'public',
    authoringApproval: 'auto',
    authoringCertificate: 'none',
};

describe('course authoring service', () => {
    test('a partial PATCH leaves omitted course fields unchanged', () => {
        const existing = {
            ...course,
            examCategoryKey: 'SALES',
            description: '<p>Existing</p>',
            preTestConfig: { examSetId: 1 },
        };

        expect(prepareCourseData({}, existing)).toEqual(expect.objectContaining({
            authoringType: 'EXAM',
            mediaCourseId: null,
            examCategoryKey: 'SALES',
        }));
        expect(prepareCourseData({}, existing)).not.toHaveProperty('description');
    });

    test('an EXAM round cannot change exam set after its first attempt', () => {
        const existing = {
            code: 'R1',
            name: 'Round 1',
            detail: '<p>Detail</p>',
            groupIds: [],
            examConfig: { examSetId: 1 },
        };

        expect(() => prepareRoundData({ exam: examSettings(2) }, course, existing, [{ startedAt: new Date() }]))
            .toThrow('locked');
    });

    test('course deletion is refused while an enrolment exists', () => {
        expect(() => assertNoEnrollments(1, 'course')).toThrow('cannot be deleted');
    });

    test('round deletion is refused while an enrolment exists', () => {
        expect(() => assertNoEnrollments(1, 'round')).toThrow('cannot be deleted');
    });

    test('an instructor can manage a course they created', () => {
        expect(canManageCourse({ role: 'instructor', uid: 4 }, { createdById: 4 })).toBe(true);
    });

    test('an instructor cannot manage a course created by someone else', () => {
        expect(canManageCourse({ role: 'instructor', uid: 4 }, { createdById: 5 })).toBe(false);
    });

    test('result reset only deletes the selected learner exam attempt', async () => {
        const deleteMany = jest.fn().mockResolvedValue({ count: 1 });

        await resetRoundExamResult({ quizAttempt: { deleteMany } }, 8, 3);

        expect(deleteMany).toHaveBeenCalledWith({ where: { enrollmentId: 8, quizId: 3 } });
    });

    test('reports available when the same service predicate permits enrolment', async () => {
        const db = {
            cohorts: {
                findMany: jest.fn(async () => [{
                    id: 61,
                    name: 'Open round',
                    start_at: null,
                    end_at: null,
                    registration_start: null,
                    registration_end: null,
                    max_learners: 1,
                    authoringStatus: 'active',
                    groupIds: [],
                    courses: {
                        authoringStatus: 'active',
                        course_prerequisites_course_prerequisites_course_id_organization_idTocourses: [],
                    },
                }]),
            },
            user: { findUnique: jest.fn(async () => ({ id: 7, status: 'active' })) },
            enrollment: {
                findUnique: jest.fn(async () => null),
                count: jest.fn(async () => 0),
            },
        };

        await expect(listAuthoringRoundChoices({ prisma: db, organizationId: 1, userId: 7, courseId: 46 }))
            .resolves.toEqual([{ id: 61, name: 'Open round', startAt: null, endAt: null, available: true }]);
    });
});

function examSettings(examSetId) {
    return {
        examSetId,
        timeLimitMin: 60,
        warningTimeMin: 10,
        passMark: 50,
        questionsPerRow: 1,
        showAnswers: false,
        showFeedback: false,
        shuffleQuestions: false,
        shuffleAnswers: false,
    };
}

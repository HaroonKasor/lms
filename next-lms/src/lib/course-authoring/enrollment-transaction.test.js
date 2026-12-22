jest.mock('@/lib/server/enrollment-rules', () => ({
    findMissingPrerequisites: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/lib/server/user-group-membership-db', () => ({
    getUserGroupMapByUserIds: jest.fn().mockResolvedValue(new Map()),
}));

jest.mock('@/lib/server/group-directory-db', () => ({
    getGroupCodesByIdsFromDb: jest.fn().mockResolvedValue(new Map()),
}));

import { enrollInAuthoringRound } from './service';
import { getUserGroupMapByUserIds } from '@/lib/server/user-group-membership-db';
import { getGroupCodesByIdsFromDb } from '@/lib/server/group-directory-db';

describe('authoring round enrolment', () => {
    test('the last-seat check is performed in a serializable transaction', async () => {
        const tx = {
            cohorts: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 2,
                    authoringStatus: 'active',
                    max_learners: 1,
                    groupIds: [],
                    courses: {
                        authoringStatus: 'active',
                        course_prerequisites_course_prerequisites_course_id_organization_idTocourses: [],
                    },
                }),
            },
            user: { findUnique: jest.fn().mockResolvedValue({ id: 4, status: 'active' }) },
            enrollment: {
                count: jest.fn().mockResolvedValue(0),
                findUnique: jest.fn().mockResolvedValue(null),
                upsert: jest.fn().mockResolvedValue({ id: 9, status: 'enrolled' }),
            },
        };
        const $transaction = jest.fn((callback) => callback(tx));

        await enrollInAuthoringRound({
            prisma: { $transaction },
            organizationId: 1,
            userId: 4,
            courseId: 3,
            cohortId: 2,
        });

        expect($transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    });
});

test.each(['map', 'tables'])('an allowed group can enroll under GROUPS_SOURCE=%s', async (source) => {
    const prior = process.env.GROUPS_SOURCE;
    process.env.GROUPS_SOURCE = source;
    getUserGroupMapByUserIds.mockResolvedValue(new Map([[4, ['LEARNER']]]));
    getGroupCodesByIdsFromDb.mockResolvedValue(new Map([[99, 'LEARNER']]));
    const tx = {
        cohorts: { findFirst: jest.fn().mockResolvedValue({ id: 2, authoringStatus: 'active', groupIds: [99], courses: { authoringStatus: 'active', course_prerequisites_course_prerequisites_course_id_organization_idTocourses: [] } }) },
        user: { findUnique: jest.fn().mockResolvedValue({ id: 4, status: 'active' }) },
        enrollment: { count: jest.fn().mockResolvedValue(0), findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({ id: 9 }) },
    };
    await expect(enrollInAuthoringRound({ prisma: { $transaction: (callback) => callback(tx) }, organizationId: 1, userId: 4, courseId: 3, cohortId: 2 })).resolves.toEqual(expect.objectContaining({ pending: false }));
    if (prior === undefined) delete process.env.GROUPS_SOURCE; else process.env.GROUPS_SOURCE = prior;
});

test.each(['map', 'tables'])('an outside group is rejected under GROUPS_SOURCE=%s', async (source) => {
    const prior = process.env.GROUPS_SOURCE;
    process.env.GROUPS_SOURCE = source;
    getUserGroupMapByUserIds.mockResolvedValue(new Map([[4, ['OTHER']]]));
    getGroupCodesByIdsFromDb.mockResolvedValue(new Map([[99, 'LEARNER']]));
    const tx = {
        cohorts: { findFirst: jest.fn().mockResolvedValue({ id: 2, authoringStatus: 'active', groupIds: [99], courses: { authoringStatus: 'active', course_prerequisites_course_prerequisites_course_id_organization_idTocourses: [] } }) },
        user: { findUnique: jest.fn().mockResolvedValue({ id: 4, status: 'active' }) },
        enrollment: { count: jest.fn().mockResolvedValue(0), findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
    };
    await expect(enrollInAuthoringRound({ prisma: { $transaction: (callback) => callback(tx) }, organizationId: 1, userId: 4, courseId: 3, cohortId: 2 })).rejects.toMatchObject({ code: 'GROUP_RESTRICTED' });
    if (prior === undefined) delete process.env.GROUPS_SOURCE; else process.env.GROUPS_SOURCE = prior;
});

describe('QA round 2 F8 / F23', () => {
    const round = {
        id: 2, authoringStatus: 'active', max_learners: 1, groupIds: [],
        courses: { authoringStatus: 'active', course_prerequisites_course_prerequisites_course_id_organization_idTocourses: [] },
    };
    const txWith = (existing, count = 0) => ({
        cohorts: { findFirst: jest.fn().mockResolvedValue(round) },
        user: { findUnique: jest.fn().mockResolvedValue({ id: 4, status: 'active' }) },
        enrollment: { count: jest.fn().mockResolvedValue(count), findUnique: jest.fn().mockResolvedValue(existing), upsert: jest.fn().mockResolvedValue({ id: 9, status: 'enrolled' }) },
    });
    const args = (prisma) => ({ prisma, organizationId: 1, userId: 4, courseId: 3, cohortId: 2 });
    const conflict = () => Object.assign(new Error('write conflict'), { code: 'P2034' });

    test('a serialization conflict is retried; the loser then sees ROUND_FULL, never P2034', async () => {
        const tx = txWith(null, 1);
        const $transaction = jest.fn().mockRejectedValueOnce(conflict()).mockImplementation((callback) => callback(tx));
        await expect(enrollInAuthoringRound(args({ $transaction }))).rejects.toMatchObject({ code: 'ROUND_FULL' });
        expect($transaction).toHaveBeenCalledTimes(2);
        expect(tx.enrollment.upsert).not.toHaveBeenCalled();
    });

    test('retries are bounded and end in a coded ENROLLMENT_BUSY', async () => {
        const $transaction = jest.fn().mockImplementation(() => Promise.reject(conflict()));
        await expect(enrollInAuthoringRound(args({ $transaction }))).rejects.toMatchObject({ code: 'ENROLLMENT_BUSY' });
        expect($transaction).toHaveBeenCalledTimes(4);
    });

    test('a rejected enrolment cannot re-enrol itself: ENROLLMENT_REJECTED', async () => {
        const tx = txWith({ id: 9, status: 'rejected', cohort_id: 2 });
        await expect(enrollInAuthoringRound(args({ $transaction: (callback) => callback(tx) }))).rejects.toMatchObject({ code: 'ENROLLMENT_REJECTED' });
        expect(tx.enrollment.upsert).not.toHaveBeenCalled();
    });
});

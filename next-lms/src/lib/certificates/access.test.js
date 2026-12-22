/** @jest-environment node */
import { canAccessCertificate, isHeldByQuestionnaire } from './access';

const learner = (uid) => ({ uid, role: 'learner', isAdmin: false });
const courseCert = {
    userId: 7n,
    learningPathId: null,
    enrollment: { userId: 7n, courses: { createdById: 20n, course_instructors: [{ userId: 30n }] } },
};
const pathCert = { userId: 7n, learningPathId: 3n, enrollment: null };

describe('canAccessCertificate', () => {
    test('the holder can open a course certificate and a path certificate', async () => {
        expect(await canAccessCertificate(learner(7), courseCert)).toBe(true);
        expect(await canAccessCertificate(learner(7), pathCert)).toBe(true);
    });

    test('another learner on the same path cannot open the holder path certificate', async () => {
        const withAssignees = { ...pathCert, learningPath: { user_learning_paths: [{ user_id: 7n }, { user_id: 8n }] } };
        expect(await canAccessCertificate(learner(8), withAssignees)).toBe(false);
    });

    test('a path certificate without a holder is admin-only', async () => {
        expect(await canAccessCertificate(learner(7), { ...pathCert, userId: null })).toBe(false);
        expect(await canAccessCertificate({ uid: 1, role: 'admin', isAdmin: true }, { ...pathCert, userId: null })).toBe(true);
    });

    test('course instructors reach course certificates but not path certificates anchored to their course', async () => {
        const instructor = { uid: 30, role: 'instructor', isAdmin: false };
        expect(await canAccessCertificate(instructor, courseCert)).toBe(true);
        expect(await canAccessCertificate(instructor, { ...courseCert, userId: 7n, learningPathId: 3n })).toBe(false);
        expect(await canAccessCertificate({ uid: 31, role: 'instructor' }, courseCert)).toBe(false);
    });
});

describe('isHeldByQuestionnaire', () => {
    const gated = (responses, questionnaire = { id: 9n, enabled: true, requiredForCertificate: true, deletedAt: null }) => ({
        learningPathId: null,
        enrollment: { questionnaireResponses: responses, courses: { questionnaire } },
    });

    test('held until the bound questionnaire is answered', () => {
        expect(isHeldByQuestionnaire(gated([]))).toBe(true);
        expect(isHeldByQuestionnaire(gated([{ questionnaireId: 2n }]))).toBe(true);
        expect(isHeldByQuestionnaire(gated([{ questionnaireId: 9n }]))).toBe(false);
        expect(isHeldByQuestionnaire(gated([{ questionnaireId: 9 }]))).toBe(false);
    });

    test('not held when the questionnaire is optional, disabled, deleted or absent', () => {
        expect(isHeldByQuestionnaire(gated([], { id: 9n, enabled: true, requiredForCertificate: false, deletedAt: null }))).toBe(false);
        expect(isHeldByQuestionnaire(gated([], { id: 9n, enabled: false, requiredForCertificate: true, deletedAt: null }))).toBe(false);
        expect(isHeldByQuestionnaire(gated([], { id: 9n, enabled: true, requiredForCertificate: true, deletedAt: new Date() }))).toBe(false);
        expect(isHeldByQuestionnaire(gated([], null))).toBe(false);
    });

    test('path certificates are never held', () => {
        expect(isHeldByQuestionnaire({ ...gated([]), learningPathId: 3n })).toBe(false);
    });
});

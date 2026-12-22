import {
    applyCourseType,
    isCatalogueVisible,
    richTextToPlainText,
    sanitizeRichText,
    validateGradeBands,
    validatePublishing,
} from './rules';
import { checkAuthoringEnrollment } from './enrollment';

const enrollmentBase = {
    course: { authoringStatus: 'active' },
    round: {
        authoringStatus: 'active',
        registration_start: null,
        registration_end: null,
        max_learners: 1,
        groupIds: [],
    },
    user: { status: 'active' },
    userGroups: [],
    missingPrerequisites: [],
    enrolledCount: 0,
};

describe('course authoring rules', () => {
    test('switching a MEDIA course clears its media binding', () => {
        expect(applyCourseType({ type: 'CLASSROOM' }, {
            authoringType: 'MEDIA',
            mediaCourseId: 12,
            examCategoryKey: null,
        })).toMatchObject({
            authoringType: 'CLASSROOM',
            mediaCourseId: null,
            examCategoryKey: null,
        });
    });

    test('EXAM courses cannot change type', () => {
        expect(() => applyCourseType({ type: 'MEDIA' }, {
            authoringType: 'EXAM',
            examCategoryKey: 'SALES',
        })).toThrow('cannot change type');
    });

    test('saved EXAM categories cannot change', () => {
        expect(() => applyCourseType({ type: 'EXAM', examCategoryKey: 'OTHER' }, {
            authoringType: 'EXAM',
            examCategoryKey: 'SALES',
        })).toThrow('locked');
    });

    test('a full save requires an explicit publishing status', () => {
        expect(() => validatePublishing({}, { type: 'CLASSROOM' })).toThrow('Choose a status');
    });

    test('a draft save is inactive and hidden', () => {
        expect(validatePublishing({}, { draft: true })).toEqual({
            authoringStatus: 'inactive',
            authoringVisibility: 'hidden',
        });
    });

    test('certificate issuance requires both certificate switches', () => {
        expect(() => validatePublishing({
            status: 'active',
            visibility: 'public',
            approval: 'auto',
            certificate: 'issue',
        }, { type: 'CLASSROOM' })).toThrow('Certificate settings');
    });

    test('grade bands report the remaining uncovered scores', () => {
        expect(validateGradeBands([
            { name: 'Pass', min: 0, max: 59 },
            { name: 'Good', min: 60, max: 79 },
        ]).uncovered).toEqual([[80, 100]]);
    });

    test('the first grade band starts at zero', () => {
        expect(() => validateGradeBands([{ name: 'Bad', min: 1, max: 100 }])).toThrow('consecutive');
    });

    test('grade-band names are unique without case sensitivity', () => {
        expect(() => validateGradeBands([
            { name: 'Same', min: 0, max: 20 },
            { name: 'same', min: 21, max: 100 },
        ])).toThrow('unique');
    });

    test('enrolment rejects inactive courses first', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            course: { authoringStatus: 'inactive' },
        }).code).toBe('COURSE_INACTIVE');
    });

    test('enrolment rejects inactive rounds after active courses', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            round: { ...enrollmentBase.round, authoringStatus: 'inactive' },
        }).code).toBe('ROUND_INACTIVE');
    });

    test('enrolment rejects closed registration before user checks', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            round: { ...enrollmentBase.round, registration_end: new Date(Date.now() - 1000) },
        }).code).toBe('REGISTRATION_CLOSED');
    });

    test('enrolment rejects inactive users after registration checks', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            user: { status: 'inactive' },
        }).code).toBe('USER_INACTIVE');
    });

    test('enrolment checks group restrictions before prerequisites', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            round: { ...enrollmentBase.round, groupIds: [99] },
            missingPrerequisites: [{ id: 3 }],
        }).code).toBe('GROUP_RESTRICTED');
    });

    test('enrolment reports missing prerequisites before duplicate enrolment', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            missingPrerequisites: [{ id: 3 }],
            existingEnrollment: { status: 'enrolled' },
        }).code).toBe('PREREQUISITES_MISSING');
    });

    test('enrolment rejects duplicates before checking seats', () => {
        expect(checkAuthoringEnrollment({
            ...enrollmentBase,
            existingEnrollment: { status: 'enrolled' },
            enrolledCount: 1,
        }).code).toBe('ALREADY_ENROLLED');
    });

    test('enrolment rejects a full round after earlier checks', () => {
        expect(checkAuthoringEnrollment({ ...enrollmentBase, enrolledCount: 1 }).code).toBe('ROUND_FULL');
    });

    test('the catalogue requires a visible active course, category, and round', () => {
        expect(isCatalogueVisible({
            authoringStatus: 'active',
            authoringVisibility: 'public',
            categories: { isActive: true },
            cohorts: [{ authoringStatus: 'active', authoringVisibility: 'public' }],
        })).toBe(true);
    });

    test('course rich text has a stable allowlist and a plain-text alternative', () => {
        const html = sanitizeRichText('<p>เรียน <strong>จริง</strong> <a href="javascript:alert(1)" onclick="x()">ลิงก์</a><script>alert(1)</script></p>');
        expect(html).toBe('<p>เรียน <strong>จริง</strong> <a rel="noopener noreferrer">ลิงก์</a></p>');
        expect(richTextToPlainText(html)).toBe('เรียน จริง ลิงก์');
    });
});

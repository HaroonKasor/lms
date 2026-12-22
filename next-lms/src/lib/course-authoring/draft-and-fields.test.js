/** @jest-environment node */
// 4b item 8 (draft save) and item 9 (pre/post-test field codes).
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { quiz: { findMany: jest.fn() } } }));

import prisma from '@/lib/prisma';
import { validatePublishing } from './rules';
import { prepareCourseData } from './service';
import { validateExamSetReferences } from './route-utils';

describe('item 8: draft save', () => {
    test('a draft stays inactive and hidden but keeps the approval and certificate choices', () => {
        expect(validatePublishing({ status: 'active', visibility: 'public', approval: 'admin', certificate: 'issue', autoApproveCertificate: true, allowPrint: false }, { draft: true }))
            .toEqual({ authoringStatus: 'inactive', authoringVisibility: 'hidden', authoringApproval: 'admin', authoringCertificate: 'issue', autoApproveCertificate: true, allowCertificatePrint: false });
        expect(validatePublishing({}, { draft: true })).toEqual({ authoringStatus: 'inactive', authoringVisibility: 'hidden' });
        expect(() => validatePublishing({ approval: 'maybe' }, { draft: true })).toThrow(expect.objectContaining({ code: 'INVALID_APPROVAL', field: 'approval' }));
    });

    test('saveDraft on a live course is refused with COURSE_NOT_DRAFT instead of unpublishing it', () => {
        const live = { authoringType: 'CLASSROOM', authoringStatus: 'active', description: '<p>x</p>' };
        expect(() => prepareCourseData({ title: 'x' }, live, { draft: true })).toThrow(expect.objectContaining({ code: 'COURSE_NOT_DRAFT' }));
        const draft = { ...live, authoringStatus: 'inactive' };
        expect(prepareCourseData({ approval: 'auto' }, draft, { draft: true })).toEqual(expect.objectContaining({ authoringStatus: 'inactive', authoringApproval: 'auto' }));
    });
});

describe('item 9: pre/post-test errors name their block', () => {
    const base = { examSetId: 4, timeLimitMin: 30, warningTimeMin: 5, passMark: 60, attempts: 2 };
    test.each([
        [{ preTest: { ...base, passMark: 120 } }, 'preTest.passMark'],
        [{ postTest: { ...base, passMark: -1 } }, 'postTest.passMark'],
        [{ postTest: { ...base, attempts: 0 } }, 'postTest.attempts'],
        [{ preTest: { ...base, timeLimitMin: 0 } }, 'preTest.timeLimitMin'],
        [{ postTest: { ...base, gradeBands: 'x' } }, 'postTest.gradeBands'],
    ])('%j → %s', (payload, field) => {
        expect(() => prepareCourseData({ ...payload, description: '<p>x</p>' }, { authoringType: 'CLASSROOM', authoringStatus: 'inactive', description: '<p>x</p>' }))
            .toThrow(expect.objectContaining({ field }));
    });

    test('a missing exam set names the pre- or post-test that uses it', async () => {
        const scope = { session: { uid: 1, isAdmin: true }, organizationId: 8 };
        prisma.quiz.findMany.mockResolvedValue([{ id: 4n }]);
        await expect(validateExamSetReferences([{ examSetId: 4 }, { examSetId: 99 }], scope)).rejects.toMatchObject({ code: 'INVALID_EXAM_SET', field: 'postTest.examSetId' });
        await expect(validateExamSetReferences([{ examSetId: 98 }, null], scope)).rejects.toMatchObject({ field: 'preTest.examSetId' });
        await expect(validateExamSetReferences([{ examSetId: 98 }], scope)).rejects.toMatchObject({ field: 'examSetId' });
        await expect(validateExamSetReferences([{ examSetId: 4 }, { examSetId: 4 }], scope)).resolves.toBeUndefined();
    });

    test('QA round 3 N2: an instructor may only use exam sets of courses they created', async () => {
        prisma.quiz.findMany.mockResolvedValue([]);
        const instructor = { session: { uid: 37, role: 'instructor', isAdmin: false }, organizationId: 8 };
        await expect(validateExamSetReferences([{ examSetId: 3 }], instructor)).rejects.toMatchObject({ code: 'INVALID_EXAM_SET', field: 'examSetId' });
        expect(prisma.quiz.findMany.mock.calls.at(-1)[0].where.course).toEqual({ organization_id: 8, createdById: 37 });
        await validateExamSetReferences([{ examSetId: 3 }], { session: { uid: 1, isAdmin: true }, organizationId: 8 }).catch(() => null);
        expect(prisma.quiz.findMany.mock.calls.at(-1)[0].where.course).toEqual({ organization_id: 8 });
        await expect(validateExamSetReferences([{ examSetId: 3 }])).rejects.toThrow('caller scope');
    });
});

describe('4b item 10 / 4c item 9: canonical bindings', () => {
    test('legacy questionnaire.surveyId and certificateTemplateKey are not written (ids are bound by their own endpoints)', () => {
        const data = prepareCourseData({
            description: '<p>x</p>', status: 'active', visibility: 'public', approval: 'auto', certificate: 'issue',
            autoApproveCertificate: true, allowPrint: true, certificateTemplateKey: 'tpl-old', questionnaire: { enabled: true, surveyId: 'S-1' },
        }, { authoringType: 'CLASSROOM', authoringStatus: 'inactive', description: '<p>x</p>' });
        expect(data).not.toHaveProperty('questionnaireSurveyKey');
        expect(data).not.toHaveProperty('certificateTemplateKey');
        expect(data).toEqual(expect.objectContaining({ authoringCertificate: 'issue', autoApproveCertificate: true, allowCertificatePrint: true }));
    });
});

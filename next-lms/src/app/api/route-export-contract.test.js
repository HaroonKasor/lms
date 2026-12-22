/** @jest-environment node */

import * as notes from './notes/route';
import * as notesById from './notes/[id]/route';
import * as questionnaires from './admin/questionnaires/route';
import * as questionnaireById from './admin/questionnaires/[id]/route';
import * as duplicate from './admin/questionnaires/[id]/duplicate/route';
import * as results from './admin/questionnaires/[id]/results/route';
import * as courseQuestionnaire from './courses/[id]/questionnaire/route';
import * as courseBinding from './admin/courses/[id]/questionnaire/route';
import * as reviews from './course-reviews/route';
import * as reviewById from './course-reviews/[id]/route';

const allowed = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'dynamic', 'dynamicParams', 'revalidate', 'fetchCache', 'runtime', 'preferredRegion', 'maxDuration']);

test('Notes, Questionnaire, and Reviews route modules export only route contracts', () => {
    for (const route of [notes, notesById, questionnaires, questionnaireById, duplicate, results, courseQuestionnaire, courseBinding, reviews, reviewById]) {
        expect(Object.keys(route).filter((name) => !allowed.has(name))).toEqual([]);
    }
});

test('Learner, auth and QR route modules changed on 2026-11-14 export only route contracts', async () => {
    const modules = await Promise.all([
        import('./enrollments/route'),
        import('./enrollments/[id]/cancel/route'),
        import('./enroll/qr/route'),
        import('./me/paths/route'),
        import('./me/learning-time/route'),
        import('./me/upcoming/route'),
        import('./me/results/route'),
        import('./certificates/route'),
        import('./certificates/[code]/pdf/route'),
        import('./certificates/[code]/render-data/route'),
        import('./auth/register/route'),
        import('./auth/login/route'),
        import('./auth/reset-password/route'),
        import('./auth/verify-email/route'),
        import('./my-learning-summary/route'),
        import('../enroll/qr/route'),
    ]);
    for (const route of modules) {
        expect(Object.keys(route).filter((name) => !allowed.has(name))).toEqual([]);
    }
});

test('Question-bank and quiz-attempt route modules export only route contracts', async () => {
    const modules = await Promise.all([
        import('./admin/question-bank/banks/route'),
        import('./admin/question-bank/banks/[bankId]/route'),
        import('./admin/question-bank/banks/[bankId]/categories/route'),
        import('./admin/question-bank/banks/[bankId]/categories/[categoryId]/route'),
        import('./admin/question-bank/banks/[bankId]/questions/route'),
        import('./admin/question-bank/banks/[bankId]/import/route'),
        import('./admin/question-bank/banks/[bankId]/import/template/route'),
        import('./admin/question-bank/banks/[bankId]/export/route'),
        import('./admin/question-bank/banks/[bankId]/analysis/route'),
        import('./admin/question-bank/questions/[questionId]/route'),
        import('./admin/question-bank/quizzes/route'),
        import('./admin/question-bank/quizzes/[quizId]/route'),
        import('./admin/question-bank/quizzes/[quizId]/rules/route'),
        import('./admin/question-bank/quizzes/[quizId]/analysis/route'),
        import('./quizzes/route'),
        import('./quizzes/[id]/attempts/route'),
        import('./quizzes/attempts/[attemptId]/route'),
        import('./quizzes/attempts/[attemptId]/answers/route'),
        import('./quizzes/attempts/[attemptId]/submit/route'),
    ]);
    for (const route of modules) {
        expect(Object.keys(route).filter((name) => !allowed.has(name))).toEqual([]);
    }
});

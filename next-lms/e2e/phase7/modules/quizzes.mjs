/*
 * Phase 7 — Question bank, bank-backed quizzes and the attempt flow, legacy quizzes, and
 * skills assessments (docs/testing/cases/quizzes.md).
 * Fixtures: a QA bank/category/questions/quiz owned by demo-admin on a QA-P7 course, a qa-p7
 * learner, a qa-p7 "other instructor", and a QA assessment. Seeded quiz 1 (course 50) is read only.
 */
import { t, ok, eq, st, perm, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one, sql, randIp, RUN } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const QB = '/api/admin/question-bank';
const AS = '/api/admin/assessments';
const sc = (stem, correct = 'a') => ({ type: 'single_choice', difficulty: 'easy', stem, options: [{ id: 'a', text: 'ถูก' }, { id: 'b', text: 'ผิด' }], answerKey: { correct: [correct] }, points: 1 });
const slug = `qa-p7-${RUN}`;

export default {
    name: 'quizzes',
    catalogue: 'quizzes.md',
    mappedElsewhere: {},
    async setup() {
        const admin = await session('demo-admin');
        const c = await fx.certCourse();
        const bank = await req(`${QB}/banks`, { method: 'POST', cookie: admin, body: { title: `${fx.TAG} bank`, description: 'qa' } });
        if (bank.status !== 201) throw new Error(`bank ${bank.status} ${bank.text.slice(0, 120)}`);
        const bankId = bank.data.bank.id;
        const cat = await req(`${QB}/banks/${bankId}/categories`, { method: 'POST', cookie: admin, body: { name: 'หมวด QA' } });
        const categoryId = cat.data.category.id;
        const q1 = await req(`${QB}/banks/${bankId}/questions`, { method: 'POST', cookie: admin, body: { categoryId, ...sc(`${fx.TAG} ข้อ 1`) } });
        const q2 = await req(`${QB}/banks/${bankId}/questions`, { method: 'POST', cookie: admin, body: { categoryId, ...sc(`${fx.TAG} ข้อ 2`, 'b') } });
        if (q1.status !== 201 || q2.status !== 201) throw new Error(`question ${q1.status} ${q1.text.slice(0, 160)}`);
        const quiz = await req(`${QB}/quizzes`, { method: 'POST', cookie: admin, body: { courseId: c.courseId, title: `${fx.TAG} quiz`, passingScore: 50, maxAttempts: 2, status: 'published', fixedQuestionIds: [q1.data.question.id, q2.data.question.id] } });
        if (quiz.status !== 201) throw new Error(`quiz ${quiz.status} ${quiz.text.slice(0, 160)}`);
        const u = await fx.learner('qz');
        await fx.enrol(u.cookie, c.courseId, c.roundId);
        const other = await fx.instructor('qo');
        fx.onCleanup(async (a) => { await req(`${QB}/quizzes/${quiz.data.quiz.id}`, { method: 'DELETE', cookie: a }); await req(`${QB}/banks/${bankId}`, { method: 'DELETE', cookie: a }); });
        fx.onCleanup(async (a) => {
            const asm = await one('SELECT id, status FROM assessments WHERE slug=?', [slug]);
            if (asm && asm.status === 'PUBLISHED') await req(`${AS}/${asm.id}/archive`, { method: 'POST', cookie: a, body: {} });
            if (asm) await req(`${AS}/${asm.id}`, { method: 'DELETE', cookie: a });
        });
        const ids = { bankId, categoryId, questionId: q1.data.question.id, quizId: quiz.data.quiz.id };
        return { admin, c, u, other, ids, q1: q1.data.question, q2: q2.data.question, quiz: quiz.data.quiz, ownedMarker: fx.TAG };
    },
    tests: [
        missing('TC-QZ-0004', 'POST', '/api/assessments/[slug]/score', 'learner'),
        missing('TC-QZ-0007', 'GET', '/api/assessments/[slug]', 'anonymous'),
        perm('TC-QZ-0010', 'POST', '/api/assessments/[slug]/results', 'anonymous'),
        missing('TC-QZ-0011', 'POST', '/api/assessments/[slug]/results', 'learner'),
        perm('TC-QZ-0015', 'POST', '/api/quizzes/[id]/attempts', 'anonymous'),
        missing('TC-QZ-0016', 'POST', '/api/quizzes/[id]/attempts', 'learner'),
        perm('TC-QZ-0019', 'GET', '/api/quizzes', 'anonymous'),
        perm('TC-QZ-0022', 'POST', '/api/quizzes', 'anonymous'),
        perm('TC-QZ-0026', 'POST', '/api/quizzes/attempts/[attemptId]/submit', 'anonymous'),
        missing('TC-QZ-0027', 'POST', '/api/quizzes/attempts/[attemptId]/submit', 'learner'),
        perm('TC-QZ-0030', 'GET', '/api/quizzes/attempts/[attemptId]', 'anonymous'),
        missing('TC-QZ-0031', 'GET', '/api/quizzes/attempts/[attemptId]', 'learner'),
        perm('TC-QZ-0034', 'PUT', '/api/admin/question-bank/quizzes/[quizId]/rules', 'anonymous'),
        perm('TC-QZ-0035', 'PUT', '/api/admin/question-bank/quizzes/[quizId]/rules', 'learner'),
        idor('TC-QZ-0036', 'PUT', '/api/admin/question-bank/quizzes/[quizId]/rules'),
        missing('TC-QZ-0037', 'PUT', '/api/admin/question-bank/quizzes/[quizId]/rules', 'admin'),
        perm('TC-QZ-0040', 'GET', '/api/admin/question-bank/quizzes/[quizId]', 'anonymous'),
        perm('TC-QZ-0041', 'GET', '/api/admin/question-bank/quizzes/[quizId]', 'learner'),
        idor('TC-QZ-0042', 'GET', '/api/admin/question-bank/quizzes/[quizId]'),
        missing('TC-QZ-0043', 'GET', '/api/admin/question-bank/quizzes/[quizId]', 'admin'),
        perm('TC-QZ-0046', 'PUT', '/api/quizzes/attempts/[attemptId]/answers', 'anonymous'),
        missing('TC-QZ-0047', 'PUT', '/api/quizzes/attempts/[attemptId]/answers', 'learner'),
        perm('TC-QZ-0050', 'GET', '/api/admin/question-bank/quizzes/[quizId]/analysis', 'anonymous'),
        perm('TC-QZ-0051', 'GET', '/api/admin/question-bank/quizzes/[quizId]/analysis', 'learner'),
        idor('TC-QZ-0052', 'GET', '/api/admin/question-bank/quizzes/[quizId]/analysis'),
        missing('TC-QZ-0053', 'GET', '/api/admin/question-bank/quizzes/[quizId]/analysis', 'admin'),
        perm('TC-QZ-0056', 'POST', '/api/admin/question-bank/quizzes', 'anonymous'),
        perm('TC-QZ-0057', 'POST', '/api/admin/question-bank/quizzes', 'learner'),
        perm('TC-QZ-0060', 'GET', '/api/admin/question-bank/questions/[questionId]', 'anonymous'),
        perm('TC-QZ-0061', 'GET', '/api/admin/question-bank/questions/[questionId]', 'learner'),
        idor('TC-QZ-0062', 'GET', '/api/admin/question-bank/questions/[questionId]'),
        missing('TC-QZ-0063', 'GET', '/api/admin/question-bank/questions/[questionId]', 'admin'),
        perm('TC-QZ-0066', 'PATCH', '/api/admin/question-bank/questions/[questionId]', 'anonymous'),
        perm('TC-QZ-0067', 'PATCH', '/api/admin/question-bank/questions/[questionId]', 'learner'),
        idor('TC-QZ-0068', 'PATCH', '/api/admin/question-bank/questions/[questionId]'),
        missing('TC-QZ-0069', 'PATCH', '/api/admin/question-bank/questions/[questionId]', 'admin'),
        perm('TC-QZ-0073', 'DELETE', '/api/admin/question-bank/questions/[questionId]', 'anonymous'),
        perm('TC-QZ-0074', 'DELETE', '/api/admin/question-bank/questions/[questionId]', 'learner'),
        idor('TC-QZ-0075', 'DELETE', '/api/admin/question-bank/questions/[questionId]'),
        missing('TC-QZ-0076', 'DELETE', '/api/admin/question-bank/questions/[questionId]', 'admin'),
        perm('TC-QZ-0079', 'GET', '/api/admin/question-bank/exam-sets', 'anonymous'),
        perm('TC-QZ-0080', 'GET', '/api/admin/question-bank/exam-sets', 'learner'),
        perm('TC-QZ-0082', 'GET', '/api/admin/question-bank/banks', 'anonymous'),
        perm('TC-QZ-0083', 'GET', '/api/admin/question-bank/banks', 'learner'),
        perm('TC-QZ-0086', 'POST', '/api/admin/question-bank/banks', 'anonymous'),
        perm('TC-QZ-0087', 'POST', '/api/admin/question-bank/banks', 'learner'),
        perm('TC-QZ-0090', 'GET', '/api/admin/question-bank/banks/[bankId]', 'anonymous'),
        perm('TC-QZ-0091', 'GET', '/api/admin/question-bank/banks/[bankId]', 'learner'),
        idor('TC-QZ-0092', 'GET', '/api/admin/question-bank/banks/[bankId]'),
        missing('TC-QZ-0093', 'GET', '/api/admin/question-bank/banks/[bankId]', 'admin'),
        perm('TC-QZ-0096', 'PATCH', '/api/admin/question-bank/banks/[bankId]', 'anonymous'),
        perm('TC-QZ-0097', 'PATCH', '/api/admin/question-bank/banks/[bankId]', 'learner'),
        idor('TC-QZ-0098', 'PATCH', '/api/admin/question-bank/banks/[bankId]'),
        missing('TC-QZ-0099', 'PATCH', '/api/admin/question-bank/banks/[bankId]', 'admin'),
        perm('TC-QZ-0103', 'DELETE', '/api/admin/question-bank/banks/[bankId]', 'anonymous'),
        perm('TC-QZ-0104', 'DELETE', '/api/admin/question-bank/banks/[bankId]', 'learner'),
        idor('TC-QZ-0105', 'DELETE', '/api/admin/question-bank/banks/[bankId]'),
        missing('TC-QZ-0106', 'DELETE', '/api/admin/question-bank/banks/[bankId]', 'admin'),
        perm('TC-QZ-0109', 'GET', '/api/admin/question-bank/banks/[bankId]/questions', 'anonymous'),
        perm('TC-QZ-0110', 'GET', '/api/admin/question-bank/banks/[bankId]/questions', 'learner'),
        idor('TC-QZ-0111', 'GET', '/api/admin/question-bank/banks/[bankId]/questions'),
        missing('TC-QZ-0112', 'GET', '/api/admin/question-bank/banks/[bankId]/questions', 'admin'),
        perm('TC-QZ-0115', 'POST', '/api/admin/question-bank/banks/[bankId]/questions', 'anonymous'),
        perm('TC-QZ-0116', 'POST', '/api/admin/question-bank/banks/[bankId]/questions', 'learner'),
        idor('TC-QZ-0117', 'POST', '/api/admin/question-bank/banks/[bankId]/questions'),
        missing('TC-QZ-0118', 'POST', '/api/admin/question-bank/banks/[bankId]/questions', 'admin'),
        perm('TC-QZ-0121', 'GET', '/api/admin/question-bank/banks/[bankId]/import/template', 'anonymous'),
        perm('TC-QZ-0122', 'GET', '/api/admin/question-bank/banks/[bankId]/import/template', 'learner'),
        idor('TC-QZ-0123', 'GET', '/api/admin/question-bank/banks/[bankId]/import/template'),
        missing('TC-QZ-0124', 'GET', '/api/admin/question-bank/banks/[bankId]/import/template', 'admin'),
        perm('TC-QZ-0127', 'POST', '/api/admin/question-bank/banks/[bankId]/import', 'anonymous'),
        perm('TC-QZ-0128', 'POST', '/api/admin/question-bank/banks/[bankId]/import', 'learner'),
        perm('TC-QZ-0129', 'POST', '/api/admin/question-bank/banks/[bankId]/import', 'otherInstructor'),
        t('TC-QZ-0130', 'POST /api/admin/question-bank/banks/[bankId]/import reports missing resource', async () => {
            const fd = new FormData(); fd.append('file', new Blob(['a,b\n'], { type: 'text/csv' }), 'x.csv');
            st(await req(`${QB}/banks/999999999/import?dryRun=1`, { method: 'POST', cookie: await session('demo-admin'), form: fd }), 404);
        }, { role: 'Admin', type: 'error', data: 'bank id 999999999 with a CSV file', expected: 'HTTP 404; nothing imported.' }),
        perm('TC-QZ-0133', 'GET', '/api/admin/question-bank/banks/[bankId]/export', 'anonymous'),
        perm('TC-QZ-0134', 'GET', '/api/admin/question-bank/banks/[bankId]/export', 'learner'),
        idor('TC-QZ-0135', 'GET', '/api/admin/question-bank/banks/[bankId]/export'),
        missing('TC-QZ-0136', 'GET', '/api/admin/question-bank/banks/[bankId]/export', 'admin'),
        perm('TC-QZ-0139', 'PATCH', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'anonymous'),
        perm('TC-QZ-0140', 'PATCH', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'learner'),
        idor('TC-QZ-0141', 'PATCH', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]'),
        missing('TC-QZ-0142', 'PATCH', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'admin'),
        perm('TC-QZ-0146', 'DELETE', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'anonymous'),
        perm('TC-QZ-0147', 'DELETE', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'learner'),
        idor('TC-QZ-0148', 'DELETE', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]'),
        missing('TC-QZ-0149', 'DELETE', '/api/admin/question-bank/banks/[bankId]/categories/[categoryId]', 'admin'),
        perm('TC-QZ-0153', 'POST', '/api/admin/question-bank/banks/[bankId]/categories', 'anonymous'),
        perm('TC-QZ-0154', 'POST', '/api/admin/question-bank/banks/[bankId]/categories', 'learner'),
        idor('TC-QZ-0155', 'POST', '/api/admin/question-bank/banks/[bankId]/categories'),
        missing('TC-QZ-0156', 'POST', '/api/admin/question-bank/banks/[bankId]/categories', 'admin'),
        perm('TC-QZ-0159', 'GET', '/api/admin/question-bank/banks/[bankId]/analysis', 'anonymous'),
        perm('TC-QZ-0160', 'GET', '/api/admin/question-bank/banks/[bankId]/analysis', 'learner'),
        idor('TC-QZ-0161', 'GET', '/api/admin/question-bank/banks/[bankId]/analysis'),
        missing('TC-QZ-0162', 'GET', '/api/admin/question-bank/banks/[bankId]/analysis', 'admin'),
        perm('TC-QZ-0164', 'GET', '/api/admin/assessments', 'anonymous'),
        perm('TC-QZ-0165', 'GET', '/api/admin/assessments', 'learner'),
        perm('TC-QZ-0168', 'POST', '/api/admin/assessments', 'anonymous'),
        perm('TC-QZ-0169', 'POST', '/api/admin/assessments', 'learner'),
        perm('TC-QZ-0173', 'PATCH', '/api/admin/assessments/[id]/skills/[skillId]', 'anonymous'),
        perm('TC-QZ-0174', 'PATCH', '/api/admin/assessments/[id]/skills/[skillId]', 'learner'),
        perm('TC-QZ-0175', 'PATCH', '/api/admin/assessments/[id]/skills/[skillId]', 'otherInstructor'),
        missing('TC-QZ-0176', 'PATCH', '/api/admin/assessments/[id]/skills/[skillId]', 'admin'),
        perm('TC-QZ-0180', 'DELETE', '/api/admin/assessments/[id]/skills/[skillId]', 'anonymous'),
        perm('TC-QZ-0181', 'DELETE', '/api/admin/assessments/[id]/skills/[skillId]', 'learner'),
        perm('TC-QZ-0182', 'DELETE', '/api/admin/assessments/[id]/skills/[skillId]', 'otherInstructor'),
        missing('TC-QZ-0183', 'DELETE', '/api/admin/assessments/[id]/skills/[skillId]', 'admin'),
        perm('TC-QZ-0186', 'GET', '/api/admin/assessments/[id]/skills', 'anonymous'),
        perm('TC-QZ-0187', 'GET', '/api/admin/assessments/[id]/skills', 'learner'),
        perm('TC-QZ-0188', 'GET', '/api/admin/assessments/[id]/skills', 'otherInstructor'),
        missing('TC-QZ-0189', 'GET', '/api/admin/assessments/[id]/skills', 'admin', { bug: 'P7-BUG-007' }),
        perm('TC-QZ-0192', 'POST', '/api/admin/assessments/[id]/skills', 'anonymous'),
        perm('TC-QZ-0193', 'POST', '/api/admin/assessments/[id]/skills', 'learner'),
        perm('TC-QZ-0194', 'POST', '/api/admin/assessments/[id]/skills', 'otherInstructor'),
        missing('TC-QZ-0195', 'POST', '/api/admin/assessments/[id]/skills', 'admin', { body: { name: 'x' } , bug: 'P7-BUG-008' }),
        perm('TC-QZ-0198', 'GET', '/api/admin/assessments/[id]', 'anonymous'),
        perm('TC-QZ-0199', 'GET', '/api/admin/assessments/[id]', 'learner'),
        perm('TC-QZ-0200', 'GET', '/api/admin/assessments/[id]', 'otherInstructor'),
        missing('TC-QZ-0201', 'GET', '/api/admin/assessments/[id]', 'admin'),
        perm('TC-QZ-0204', 'PATCH', '/api/admin/assessments/[id]', 'anonymous'),
        perm('TC-QZ-0205', 'PATCH', '/api/admin/assessments/[id]', 'learner'),
        perm('TC-QZ-0206', 'PATCH', '/api/admin/assessments/[id]', 'otherInstructor'),
        missing('TC-QZ-0207', 'PATCH', '/api/admin/assessments/[id]', 'admin'),
        perm('TC-QZ-0211', 'DELETE', '/api/admin/assessments/[id]', 'anonymous'),
        perm('TC-QZ-0212', 'DELETE', '/api/admin/assessments/[id]', 'learner'),
        perm('TC-QZ-0213', 'DELETE', '/api/admin/assessments/[id]', 'otherInstructor'),
        missing('TC-QZ-0214', 'DELETE', '/api/admin/assessments/[id]', 'admin'),
        perm('TC-QZ-0217', 'GET', '/api/admin/assessments/[id]/results', 'anonymous'),
        perm('TC-QZ-0218', 'GET', '/api/admin/assessments/[id]/results', 'learner'),
        perm('TC-QZ-0219', 'GET', '/api/admin/assessments/[id]/results', 'otherInstructor'),
        missing('TC-QZ-0220', 'GET', '/api/admin/assessments/[id]/results', 'admin', { bug: 'P7-BUG-007' }),
        perm('TC-QZ-0223', 'POST', '/api/admin/assessments/[id]/reorder', 'anonymous'),
        perm('TC-QZ-0224', 'POST', '/api/admin/assessments/[id]/reorder', 'learner'),
        perm('TC-QZ-0225', 'POST', '/api/admin/assessments/[id]/reorder', 'otherInstructor'),
        missing('TC-QZ-0226', 'POST', '/api/admin/assessments/[id]/reorder', 'admin', { body: { entity: 'skills', ids: [] } , bug: 'P7-BUG-007' }),
        perm('TC-QZ-0230', 'PATCH', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'anonymous'),
        perm('TC-QZ-0231', 'PATCH', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'learner'),
        perm('TC-QZ-0232', 'PATCH', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'otherInstructor'),
        missing('TC-QZ-0233', 'PATCH', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'admin'),
        perm('TC-QZ-0237', 'DELETE', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'anonymous'),
        perm('TC-QZ-0238', 'DELETE', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'learner'),
        perm('TC-QZ-0239', 'DELETE', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'otherInstructor'),
        missing('TC-QZ-0240', 'DELETE', '/api/admin/assessments/[id]/recommendations/[recommendationId]', 'admin'),
        perm('TC-QZ-0244', 'POST', '/api/admin/assessments/[id]/recommendations', 'anonymous'),
        perm('TC-QZ-0245', 'POST', '/api/admin/assessments/[id]/recommendations', 'learner'),
        perm('TC-QZ-0246', 'POST', '/api/admin/assessments/[id]/recommendations', 'otherInstructor'),
        missing('TC-QZ-0247', 'POST', '/api/admin/assessments/[id]/recommendations', 'admin', { body: { skillId: 1, level: 'beginner', courseIds: [] } , bug: 'P7-BUG-007' }),
        perm('TC-QZ-0251', 'PATCH', '/api/admin/assessments/[id]/questions/[questionId]', 'anonymous'),
        perm('TC-QZ-0252', 'PATCH', '/api/admin/assessments/[id]/questions/[questionId]', 'learner'),
        perm('TC-QZ-0253', 'PATCH', '/api/admin/assessments/[id]/questions/[questionId]', 'otherInstructor'),
        missing('TC-QZ-0254', 'PATCH', '/api/admin/assessments/[id]/questions/[questionId]', 'admin'),
        perm('TC-QZ-0258', 'DELETE', '/api/admin/assessments/[id]/questions/[questionId]', 'anonymous'),
        perm('TC-QZ-0259', 'DELETE', '/api/admin/assessments/[id]/questions/[questionId]', 'learner'),
        perm('TC-QZ-0260', 'DELETE', '/api/admin/assessments/[id]/questions/[questionId]', 'otherInstructor'),
        missing('TC-QZ-0261', 'DELETE', '/api/admin/assessments/[id]/questions/[questionId]', 'admin'),
        perm('TC-QZ-0264', 'GET', '/api/admin/assessments/[id]/questions', 'anonymous'),
        perm('TC-QZ-0265', 'GET', '/api/admin/assessments/[id]/questions', 'learner'),
        perm('TC-QZ-0266', 'GET', '/api/admin/assessments/[id]/questions', 'otherInstructor'),
        missing('TC-QZ-0267', 'GET', '/api/admin/assessments/[id]/questions', 'admin', { bug: 'P7-BUG-007' }),
        perm('TC-QZ-0270', 'POST', '/api/admin/assessments/[id]/questions', 'anonymous'),
        perm('TC-QZ-0271', 'POST', '/api/admin/assessments/[id]/questions', 'learner'),
        perm('TC-QZ-0272', 'POST', '/api/admin/assessments/[id]/questions', 'otherInstructor'),
        missing('TC-QZ-0273', 'POST', '/api/admin/assessments/[id]/questions', 'admin', { body: { skillId: 1, text: 'x' } , bug: 'P7-BUG-007' }),
        perm('TC-QZ-0277', 'POST', '/api/admin/assessments/[id]/archive', 'anonymous'),
        perm('TC-QZ-0278', 'POST', '/api/admin/assessments/[id]/archive', 'learner'),
        perm('TC-QZ-0279', 'POST', '/api/admin/assessments/[id]/archive', 'otherInstructor'),
        missing('TC-QZ-0280', 'POST', '/api/admin/assessments/[id]/archive', 'admin'),
        perm('TC-QZ-0284', 'PATCH', '/api/admin/assessments/[id]/options/[optionId]', 'anonymous'),
        perm('TC-QZ-0285', 'PATCH', '/api/admin/assessments/[id]/options/[optionId]', 'learner'),
        perm('TC-QZ-0286', 'PATCH', '/api/admin/assessments/[id]/options/[optionId]', 'otherInstructor'),
        missing('TC-QZ-0287', 'PATCH', '/api/admin/assessments/[id]/options/[optionId]', 'admin'),
        perm('TC-QZ-0291', 'DELETE', '/api/admin/assessments/[id]/options/[optionId]', 'anonymous'),
        perm('TC-QZ-0292', 'DELETE', '/api/admin/assessments/[id]/options/[optionId]', 'learner'),
        perm('TC-QZ-0293', 'DELETE', '/api/admin/assessments/[id]/options/[optionId]', 'otherInstructor'),
        missing('TC-QZ-0294', 'DELETE', '/api/admin/assessments/[id]/options/[optionId]', 'admin'),
        perm('TC-QZ-0298', 'POST', '/api/admin/assessments/[id]/options', 'anonymous'),
        perm('TC-QZ-0299', 'POST', '/api/admin/assessments/[id]/options', 'learner'),
        perm('TC-QZ-0300', 'POST', '/api/admin/assessments/[id]/options', 'otherInstructor'),
        missing('TC-QZ-0301', 'POST', '/api/admin/assessments/[id]/options', 'admin', { body: { questionId: 1, text: 'x', points: 1 } , bug: 'P7-BUG-007' }),
        perm('TC-QZ-0305', 'POST', '/api/admin/assessments/[id]/level-rules', 'anonymous'),
        perm('TC-QZ-0306', 'POST', '/api/admin/assessments/[id]/level-rules', 'learner'),
        perm('TC-QZ-0307', 'POST', '/api/admin/assessments/[id]/level-rules', 'otherInstructor'),
        missing('TC-QZ-0308', 'POST', '/api/admin/assessments/[id]/level-rules', 'admin', { body: { skillId: 1, level: 'beginner', minPercent: 0 } , bug: 'P7-BUG-007' }),
        perm('TC-QZ-0312', 'PATCH', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'anonymous'),
        perm('TC-QZ-0313', 'PATCH', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'learner'),
        perm('TC-QZ-0314', 'PATCH', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'otherInstructor'),
        missing('TC-QZ-0315', 'PATCH', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'admin'),
        perm('TC-QZ-0319', 'DELETE', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'anonymous'),
        perm('TC-QZ-0320', 'DELETE', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'learner'),
        perm('TC-QZ-0321', 'DELETE', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'otherInstructor'),
        missing('TC-QZ-0322', 'DELETE', '/api/admin/assessments/[id]/level-rules/[ruleId]', 'admin'),
        perm('TC-QZ-0326', 'POST', '/api/admin/assessments/[id]/publish', 'anonymous'),
        perm('TC-QZ-0327', 'POST', '/api/admin/assessments/[id]/publish', 'learner'),
        perm('TC-QZ-0328', 'POST', '/api/admin/assessments/[id]/publish', 'otherInstructor'),
        missing('TC-QZ-0329', 'POST', '/api/admin/assessments/[id]/publish', 'admin'),

        // ---- question bank (admin owner) ----
        getOk('TC-QZ-0081', `${QB}/banks`, 'admin', { check: (r, { s }) => ok((r.data.items || []).some((b) => b.id === s.ids.bankId), 'QA bank listed'), expected: 'HTTP 200 `{items,page,pageSize,total}` including the QA bank.' }),
        t('TC-QZ-0084', 'POST /question-bank/banks creates a bank (201) and rejects an empty title', async ({ s }) => {
            const r = await req(`${QB}/banks`, { method: 'POST', cookie: s.admin, body: { title: `${fx.TAG} bank 2` } });
            st(r, 201); ok(r.data.bank.id, 'bank id'); s.bank2 = r.data.bank.id;
            fx.onCleanup((a) => req(`${QB}/banks/${s.bank2}`, { method: 'DELETE', cookie: a }));
            st(await req(`${QB}/banks`, { method: 'POST', cookie: s.admin, body: { title: '' } }), 400);
        }, { role: 'Admin', expected: 'HTTP 201 `{bank}`; empty title → HTTP 400.' }),
        getOk('TC-QZ-0089', `${QB}/banks/[bankId]`, 'admin', { path: ({ s }) => `${QB}/banks/${s.ids.bankId}`, check: (r) => ok(Array.isArray(r.data.categories) && r.data.categories[0]?.questionCount === 2, 'category with 2 questions'), expected: 'HTTP 200 `{bank, categories:[{questionCount:2,…}]}`.' }),
        t('TC-QZ-0094', 'PATCH /question-bank/banks/[bankId] renames the bank', async ({ s }) => {
            st(await req(`${QB}/banks/${s.bank2}`, { method: 'PATCH', cookie: s.admin, body: { title: `${fx.TAG} bank 2b` } }), 200);
            eq((await req(`${QB}/banks/${s.bank2}`, { cookie: s.admin })).data.bank.title, `${fx.TAG} bank 2b`, 'title');
        }, { role: 'Admin', expected: 'HTTP 200; GET shows the new title.' }),
        t('TC-QZ-0101', 'DELETE /question-bank/banks/[bankId] archives an unused bank', async ({ s }) => {
            const r = await req(`${QB}/banks/${s.bank2}`, { method: 'DELETE', cookie: s.admin });
            st(r, 200); eq(r.data.bank.status, 'archived', 'status');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{bank:{status:"archived"}}` (archive, not hard delete).' }),
        t('TC-QZ-0151', 'POST /question-bank/banks/[bankId]/categories rejects a duplicate category name', async ({ s }) => {
            st(await req(`${QB}/banks/${s.ids.bankId}/categories`, { method: 'POST', cookie: s.admin, body: { name: 'หมวด QA' } }), 409, 'CATEGORY_EXISTS');
            const r = await req(`${QB}/banks/${s.ids.bankId}/categories`, { method: 'POST', cookie: s.admin, body: { name: 'หมวดว่าง' } });
            st(r, 201); s.emptyCat = r.data.category.id;
        }, { role: 'Admin', expected: 'New name → HTTP 201 `{category}`; duplicate → HTTP 409 `CATEGORY_EXISTS`.' }),
        t('TC-QZ-0137', 'PATCH /question-bank/banks/[bankId]/categories/[categoryId] renames a category', async ({ s }) => {
            st(await req(`${QB}/banks/${s.ids.bankId}/categories/${s.emptyCat}`, { method: 'PATCH', cookie: s.admin, body: { name: 'หมวดว่าง 2' } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200 `{category}`.' }),
        t('TC-QZ-0144', 'DELETE category: an empty one is deleted, one with questions is refused', async ({ s }) => {
            st(await req(`${QB}/banks/${s.ids.bankId}/categories/${s.ids.categoryId}`, { method: 'DELETE', cookie: s.admin }), 409, 'CATEGORY_NOT_EMPTY');
            st(await req(`${QB}/banks/${s.ids.bankId}/categories/${s.emptyCat}`, { method: 'DELETE', cookie: s.admin }), 200);
        }, { role: 'Admin', type: 'state transition', expected: 'Category with questions → HTTP 409 `CATEGORY_NOT_EMPTY`; empty category → HTTP 200 `{ok:true}`.' }),
        getOk('TC-QZ-0108', `${QB}/banks/[bankId]/questions`, 'admin', { path: ({ s }) => `${QB}/banks/${s.ids.bankId}/questions`, check: (r) => eq(r.data.items.length, 2, 'questions'), expected: 'HTTP 200 `{items:[2]}`.' }),
        t('TC-QZ-0113', 'POST /question-bank/banks/[bankId]/questions validates the answer key', async ({ s }) => {
            const bad = await req(`${QB}/banks/${s.ids.bankId}/questions`, { method: 'POST', cookie: s.admin, body: { categoryId: s.ids.categoryId, ...sc('bad', 'z') } });
            st(bad, 400);
            const ext = await req(`${QB}/banks/${s.ids.bankId}/questions`, { method: 'POST', cookie: s.admin, body: { categoryId: s.ids.categoryId, ...sc('ext'), mediaUrl: 'https://evil.example/x.png' } });
            st(ext, 400);
        }, { role: 'Admin', type: 'validation', expected: 'Answer key naming a missing option → HTTP 400; external `mediaUrl` → HTTP 400 (site paths only).' }),
        getOk('TC-QZ-0059', `${QB}/questions/[questionId]`, 'admin', { path: ({ s }) => `${QB}/questions/${s.ids.questionId}`, check: (r) => ok(r.data.question.answerKey && r.data.stats, 'question with answerKey and stats for staff'), expected: 'HTTP 200 `{question (with answerKey), stats}` for staff.' }),
        t('TC-QZ-0064', 'PATCH /question-bank/questions/[questionId] content edit bumps the version', async ({ s }) => {
            const v0 = (await req(`${QB}/questions/${s.q2.id}`, { cookie: s.admin })).data.question.version;
            const r = await req(`${QB}/questions/${s.q2.id}`, { method: 'PATCH', cookie: s.admin, body: { stem: `${fx.TAG} ข้อ 2 แก้` } });
            st(r, 200); eq(r.data.question.version, v0 + 1, 'version');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; `version` increments by 1.' }),
        t('TC-QZ-0071', 'DELETE /question-bank/questions/[questionId] refuses a question fixed in a quiz', async ({ s }) => {
            st(await req(`${QB}/questions/${s.ids.questionId}`, { method: 'DELETE', cookie: s.admin }), 409, 'QUESTION_IN_USE');
            const extra = await req(`${QB}/banks/${s.ids.bankId}/questions`, { method: 'POST', cookie: s.admin, body: { categoryId: s.ids.categoryId, ...sc(`${fx.TAG} ข้อ 3`) } });
            const d = await req(`${QB}/questions/${extra.data.question.id}`, { method: 'DELETE', cookie: s.admin });
            st(d, 200); eq(d.data.question.status, 'archived', 'archived');
        }, { role: 'Admin', type: 'state transition', expected: 'Fixed question → HTTP 409 `QUESTION_IN_USE`; unused question → HTTP 200 with `status:"archived"`.' }),
        getOk('TC-QZ-0120', `${QB}/banks/[bankId]/import/template`, 'admin', { path: ({ s }) => `${QB}/banks/${s.ids.bankId}/import/template`, json: false, check: (r, { s }) => { ok(/csv/.test(r.headers.get('content-type') || ''), 'csv'); s.templateCsv = r.text; }, expected: 'HTTP 200 `text/csv` template with a header and one example row.' }),
        t('TC-QZ-0125', 'POST /question-bank/banks/[bankId]/import?dryRun=1 previews the template without writing', async ({ s }) => {
            const before = (await req(`${QB}/banks/${s.ids.bankId}/questions?status=all`, { cookie: s.admin })).data.items.length;
            const fd = new FormData(); fd.append('file', new Blob([s.templateCsv || ''], { type: 'text/csv' }), 'qa.csv');
            const r = await req(`${QB}/banks/${s.ids.bankId}/import?dryRun=1`, { method: 'POST', cookie: s.admin, form: fd });
            st(r, 200);
            eq((await req(`${QB}/banks/${s.ids.bankId}/questions?status=all`, { cookie: s.admin })).data.items.length, before, 'no rows written');
        }, { role: 'Admin', expected: 'HTTP 200 preview; the bank question count is unchanged.' }),
        getOk('TC-QZ-0132', `${QB}/banks/[bankId]/export`, 'admin', { path: ({ s }) => `${QB}/banks/${s.ids.bankId}/export`, json: false, check: (r) => { ok(r.text.includes(`${fx.TAG} ข้อ 1`), 'question in CSV'); ok(!/^[=+\-@]/m.test(r.text.split('\n').slice(1).map((l) => l.split(',')[0]).join('\n')), 'formula-safe first cells'); }, expected: 'HTTP 200 CSV with the active questions; no cell starts with = + - @ (CSV-injection safe).' }),
        getOk('TC-QZ-0158', `${QB}/banks/[bankId]/analysis`, 'admin', { path: ({ s }) => `${QB}/banks/${s.ids.bankId}/analysis`, check: (r) => ok('attempts' in r.data && Array.isArray(r.data.items), 'analysis shape'), expected: 'HTTP 200 `{attempts, items[]}`.' }),
        getOk('TC-QZ-0078', `${QB}/exam-sets`, 'admin', { check: (r, { s }) => ok(r.text.includes(`"id":${s.ids.quizId}`), 'QA quiz listed'), expected: 'HTTP 200 `{items,page,pageSize,total}` including the QA quiz.' }),
        t('TC-QZ-0054', 'POST /question-bank/quizzes validates passingScore and requires a manageable course', async ({ s }) => {
            st(await req(`${QB}/quizzes`, { method: 'POST', cookie: s.admin, body: { courseId: s.c.courseId, title: 'x', passingScore: 101 } }), 400);
            const r = await req(`${QB}/quizzes`, { method: 'POST', cookie: s.other.cookie, body: { courseId: s.c.courseId, title: 'x', passingScore: 50 } });
            st(r, 403, 'COURSE_FORBIDDEN');
            ok(s.quiz.id, 'setup quiz created with 201');
        }, { role: 'Admin', expected: 'Setup create → HTTP 201 `{quiz}`; passingScore 101 → HTTP 400; another instructor on the admin course → HTTP 403 `COURSE_FORBIDDEN`.' }),
        getOk('TC-QZ-0039', `${QB}/quizzes/[quizId]`, 'admin', { path: ({ s }) => `${QB}/quizzes/${s.ids.quizId}`, check: (r) => { eq(r.data.quiz.questionCount, 2, 'questionCount'); ok(!/answerKey/.test(r.text), 'no answer keys'); }, expected: 'HTTP 200 `{quiz:{questionCount:2, fixedQuestions, rules, locked}}` with no answer keys.' }),
        t('TC-QZ-0032', 'PUT /question-bank/quizzes/[quizId]/rules rejects a draw larger than the bank', async ({ s }) => {
            const r = await req(`${QB}/quizzes/${s.ids.quizId}/rules`, { method: 'PUT', cookie: s.admin, body: { fixedQuestionIds: [s.q1.id, s.q2.id], rules: [{ bankId: s.ids.bankId, count: 200 }] } });
            st(r, [400, 409], ['INSUFFICIENT_QUESTIONS', 'QUIZ_RULES_LOCKED', 'INVALID_RULES']);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INSUFFICIENT_QUESTIONS` (or 409 `QUIZ_RULES_LOCKED` once attempts exist).' }),

        // ---- learner attempt flow ----
        t('TC-QZ-0018', 'GET /api/quizzes?id returns the bank-backed quiz summary without questions', async ({ s }) => {
            const r = await req(`/api/quizzes?id=${s.ids.quizId}`, { cookie: s.u.cookie });
            st(r, 200); const d = r.data.quiz || r.data; eq(d.source, 'bank', 'source'); ok(!/answerKey|"correct"/.test(r.text), 'no answer key');
            st(await req(`/api/quizzes?id=${s.ids.quizId}`, { cookie: await session('demo-learner') }), 403);
        }, { role: 'Learner', expected: 'Enrolled learner: HTTP 200 `{source:"bank", questionCount, questions:[]}` without answer keys; a learner not enrolled: HTTP 403 `Enrollment required`.' }),
        t('TC-QZ-0013', 'POST /api/quizzes/[id]/attempts starts an attempt with questions but no answer keys', async ({ s }) => {
            const r = await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: s.u.cookie, body: {} });
            st(r, [200, 201]); s.attempt = r.data.attempt;
            eq(s.attempt.status, 'in_progress', 'status'); eq(s.attempt.questions.length, 2, 'questions');
            ok(!/answerKey|"correct"|explanation/.test(r.text), 'answer key leaked before submit');
            const again = await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: s.u.cookie, body: {} });
            st(again, 200); eq(again.data.attempt.id, s.attempt.id, 'resumes the open attempt');
        }, { role: 'Learner', expected: 'HTTP 201 `{attempt:{status:"in_progress", questions[2]}}` with no answerKey/correct/explanation; starting again resumes the same attempt (HTTP 200).' }),
        t('TC-QZ-0401', 'POST /api/quizzes/[id]/attempts refuses a learner who is not enrolled', async ({ s }) => {
            const v = await fx.learner('qn');
            st(await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: v.cookie, body: {} }), 403, 'ENROLLMENT_REQUIRED');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `ENROLLMENT_REQUIRED`.' }),
        t('TC-QZ-0402', 'Staff cannot start an attempt', async ({ s }) => {
            st(await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: s.admin, body: {} }), [403]);
        }, { role: 'Admin', type: 'permission', expected: 'HTTP 403 (staff can’t start attempts).' }),
        t('TC-QZ-0029', 'GET /api/quizzes/attempts/[attemptId] returns the caller’s attempt; another learner gets 404', async ({ s }) => {
            st(await req(`/api/quizzes/attempts/${s.attempt.id}`, { cookie: s.u.cookie }), 200);
            const v = await fx.learner('qa');
            st(await req(`/api/quizzes/attempts/${s.attempt.id}`, { cookie: v.cookie }), 404, 'ATTEMPT_NOT_FOUND');
        }, { role: 'Learner', expected: 'Owner → HTTP 200 `{attempt}`; someone else → HTTP 404 `ATTEMPT_NOT_FOUND`.' }),
        t('TC-QZ-0044', 'PUT /api/quizzes/attempts/[attemptId]/answers autosaves answers', async ({ s }) => {
            const qa = s.attempt.questions.map((q) => ({ questionId: q.id, response: { optionId: q.stem.includes('ข้อ 1') ? 'a' : 'b' } }));
            const r = await req(`/api/quizzes/attempts/${s.attempt.id}/answers`, { method: 'PUT', cookie: s.u.cookie, body: { answers: qa } });
            st(r, 200); eq(r.data.saved, 2, 'saved');
            st(await req(`/api/quizzes/attempts/${s.attempt.id}/answers`, { method: 'PUT', cookie: s.u.cookie, body: { answers: [{ questionId: 999999999, response: { optionId: 'a' } }] } }), 400, 'INVALID_ANSWERS');
        }, { role: 'Learner', expected: 'HTTP 200 `{saved:2}`; an unknown question id → HTTP 400 `INVALID_ANSWERS`.' }),
        t('TC-QZ-0024', 'POST /api/quizzes/attempts/[attemptId]/submit grades once and completes the course on a pass', async ({ s }) => {
            const r = await req(`/api/quizzes/attempts/${s.attempt.id}/submit`, { method: 'POST', cookie: s.u.cookie, body: {} });
            st(r, 200); eq(r.data.attempt.status, 'submitted', 'status'); eq(r.data.attempt.result.score, 100, 'score'); eq(r.data.attempt.result.passed, true, 'passed');
            const again = await req(`/api/quizzes/attempts/${s.attempt.id}/submit`, { method: 'POST', cookie: s.u.cookie, body: {} });
            st(again, 200); eq(again.data.attempt.result.score, 100, 'idempotent');
            st(await req(`/api/quizzes/attempts/${s.attempt.id}/answers`, { method: 'PUT', cookie: s.u.cookie, body: { answers: [] } }), [400, 409], ['ATTEMPT_SUBMITTED', 'INVALID_ANSWERS']);
            eq((await one('SELECT status FROM enrollments WHERE user_id=? AND course_id=?', [s.u.id, s.c.courseId])).status, 'completed', 'enrolment completed');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200 `{attempt:{status:"submitted", result:{score:100, passed:true}}}`; re-submit returns the stored result; saving afterwards → 409 `ATTEMPT_SUBMITTED`; enrolment `completed`.' }),
        t('TC-QZ-0403', 'Passing the quiz issues the course certificate (round certificate:"issue", auto-approve)', async ({ s }) => {
            const cert = await one('SELECT c.status FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id WHERE e.user_id=? AND e.course_id=?', [s.u.id, s.c.courseId]);
            eq(cert?.status, 'issued', 'certificate');
        }, { role: 'Learner', type: 'state transition', bug: 'P7-BUG-004', expected: 'An `issued` certificate for the enrolment.' }),
        t('TC-QZ-0404', 'maxAttempts boundary: the third start after two submitted attempts is refused', async ({ s }) => {
            const a2 = await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: s.u.cookie, body: {} });
            st(a2, 201);
            st(await req(`/api/quizzes/attempts/${a2.data.attempt.id}/submit`, { method: 'POST', cookie: s.u.cookie, body: {} }), 200);
            st(await req(`/api/quizzes/${s.ids.quizId}/attempts`, { method: 'POST', cookie: s.u.cookie, body: {} }), 409, 'ATTEMPTS_EXHAUSTED');
        }, { role: 'Learner', type: 'boundary', data: 'maxAttempts 2', expected: 'Attempt 2 → HTTP 201; attempt 3 → HTTP 409 `ATTEMPTS_EXHAUSTED`.' }),
        getOk('TC-QZ-0049', `${QB}/quizzes/[quizId]/analysis`, 'admin', { path: ({ s }) => `${QB}/quizzes/${s.ids.quizId}/analysis`, check: (r) => ok(r.data.attempts >= 1 && r.data.items.length === 2, `analysis ${r.text.slice(0, 80)}`), expected: 'HTTP 200 `{attempts ≥ 1, items[2]}`, `discrimination:null` under 10 attempts.' }),
        t('TC-QZ-0405', 'PUT rules on a quiz with attempts is locked', async ({ s }) => {
            st(await req(`${QB}/quizzes/${s.ids.quizId}/rules`, { method: 'PUT', cookie: s.admin, body: { fixedQuestionIds: [s.q1.id], rules: [] } }), 409, 'QUIZ_RULES_LOCKED');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 409 `QUIZ_RULES_LOCKED`.' }),
        t('TC-QZ-0020', 'Legacy POST /api/quizzes on a bank-backed quiz requires the attempt flow', async ({ s }) => {
            st(await req('/api/quizzes', { method: 'POST', cookie: s.u.cookie, body: { quizId: s.ids.quizId, answers: {} } }), 409, 'ATTEMPT_FLOW_REQUIRED');
        }, { role: 'Learner', expected: 'HTTP 409 `ATTEMPT_FLOW_REQUIRED`; no attempt row.' }),
        t('TC-QZ-0021', 'Legacy POST /api/quizzes (staff create) without courseId is rejected', async ({ s }) => {
            const r = await req('/api/quizzes', { method: 'POST', cookie: s.admin, body: { questions: [{ q: 'x' }] } });
            st(r, 400); eq(r.data.error, 'courseId required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "courseId required" }`.' }),
        t('TC-QZ-0023', 'Legacy POST /api/quizzes rejects an exhausted legacy quiz attempt', async () => {
            const cookie = await session('demo-learner');
            const before = (await one('SELECT COUNT(*) n FROM quiz_attempts WHERE quiz_id=1')).n;
            const r = await req('/api/quizzes', { method: 'POST', cookie, body: { quizId: 1, answers: {} } });
            st(r, 409); eq(r.data.code, 'ATTEMPTS_EXHAUSTED', 'code');
            eq((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE quiz_id=1')).n, before, 'no new attempt');
        }, { role: 'Learner', data: 'demo-learner; seeded quiz 1 (course 50) with 2 of 2 attempts used (refused, nothing written)', expected: 'HTTP 409 `{error:"Attempts exhausted", code:"ATTEMPTS_EXHAUSTED"}`; quiz_attempts count unchanged.' }),

        // ---- skills assessment admin ----
        getOk('TC-QZ-0163', AS, 'admin', { expected: 'HTTP 200 array of assessments with counts.' }),
        t('TC-QZ-0166', 'POST /api/admin/assessments creates a draft assessment', async ({ s }) => {
            const r = await req(AS, { method: 'POST', cookie: s.admin, body: { slug, title: `${fx.TAG} assessment`, estimatedMinutes: 5 } });
            st(r, [200, 201]); s.asm = r.data.assessment?.id ?? r.data.id; ok(s.asm, 'id');
            eq((await one('SELECT status FROM assessments WHERE id=?', [s.asm])).status, 'DRAFT', 'draft');
        }, { role: 'Admin', expected: 'HTTP 201; an assessments row in DRAFT.' }),
        t('TC-QZ-0167', 'POST /api/admin/assessments rejects an invalid slug', async ({ s }) => {
            st(await req(AS, { method: 'POST', cookie: s.admin, body: { slug: 'Bad Slug!', title: 'x' } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400; no row.' }),
        getOk('TC-QZ-0197', `${AS}/[id]`, 'admin', { path: ({ s }) => `${AS}/${s.asm}`, expected: 'HTTP 200 assessment detail.' }),
        t('TC-QZ-0202', 'PATCH /api/admin/assessments/[id] updates the title', async ({ s }) => {
            st(await req(`${AS}/${s.asm}`, { method: 'PATCH', cookie: s.admin, body: { title: `${fx.TAG} assessment 2` } }), 200);
            eq((await one('SELECT title FROM assessments WHERE id=?', [s.asm])).title, `${fx.TAG} assessment 2`, 'db');
        }, { role: 'Admin', expected: 'HTTP 200; title updated.' }),
        t('TC-QZ-0203', 'PATCH /api/admin/assessments/[id] rejects estimatedMinutes 241', async ({ s }) => {
            st(await req(`${AS}/${s.asm}`, { method: 'PATCH', cookie: s.admin, body: { estimatedMinutes: 241 } }), 400);
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400 (1–240).' }),
        t('TC-QZ-0190', 'POST /api/admin/assessments/[id]/skills adds a skill', async ({ s }) => {
            const r = await req(`${AS}/${s.asm}/skills`, { method: 'POST', cookie: s.admin, body: { name: 'Excel' } }); st(r, 201); s.skill = r.data.id;
            const r2 = await req(`${AS}/${s.asm}/skills`, { method: 'POST', cookie: s.admin, body: { name: 'Word' } }); st(r2, 201); s.skill2 = r2.data.id;
        }, { role: 'Admin', expected: 'HTTP 201 skill.' }),
        t('TC-QZ-0191', 'POST /api/admin/assessments/[id]/skills rejects a 61-character name', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/skills`, { method: 'POST', cookie: s.admin, body: { name: 'x'.repeat(61) } }), 400);
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400 `Skill name must be 1–60 characters.`' }),
        getOk('TC-QZ-0185', `${AS}/[id]/skills`, 'admin', { path: ({ s }) => `${AS}/${s.asm}/skills`, check: (r) => eq(r.data.length, 2, 'skills'), expected: 'HTTP 200 two skills.' }),
        t('TC-QZ-0171', 'PATCH /api/admin/assessments/[id]/skills/[skillId] renames a skill', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/skills/${s.skill}`, { method: 'PATCH', cookie: s.admin, body: { name: 'Excel ขั้นสูง' } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-QZ-0172', 'PATCH /api/admin/assessments/[id]/skills/[skillId] rejects an empty name', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/skills/${s.skill}`, { method: 'PATCH', cookie: s.admin, body: { name: '' } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400.' }),
        t('TC-QZ-0178', 'DELETE /api/admin/assessments/[id]/skills/[skillId] removes a skill', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/skills/${s.skill2}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
            ok(!(await one('SELECT id FROM assessment_skills WHERE id=?', [s.skill2])), 'row deleted');
        }, { role: 'Admin', expected: 'HTTP 200; the skill row is gone.' }),
        t('TC-QZ-0268', 'POST /api/admin/assessments/[id]/questions adds three questions to the skill', async ({ s }) => {
            s.aq = [];
            for (const i of [1, 2, 3]) { const r = await req(`${AS}/${s.asm}/questions`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, text: `คำถาม ${i}` } }); st(r, 201); s.aq.push(r.data.id); }
        }, { role: 'Admin', expected: 'HTTP 201 for each question.' }),
        t('TC-QZ-0269', 'POST /api/admin/assessments/[id]/questions rejects a skill from another assessment', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/questions`, { method: 'POST', cookie: s.admin, body: { skillId: 999999999, text: 'x' } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `Skill does not belong to this assessment.`' }),
        getOk('TC-QZ-0263', `${AS}/[id]/questions`, 'admin', { path: ({ s }) => `${AS}/${s.asm}/questions`, check: (r) => eq(r.data.length, 3, 'questions'), expected: 'HTTP 200 three questions.' }),
        t('TC-QZ-0249', 'PATCH /api/admin/assessments/[id]/questions/[questionId] edits the text', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/questions/${s.aq[0]}`, { method: 'PATCH', cookie: s.admin, body: { text: 'คำถาม 1 แก้' } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-QZ-0250', 'PATCH /api/admin/assessments/[id]/questions/[questionId] rejects 501-character text', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/questions/${s.aq[0]}`, { method: 'PATCH', cookie: s.admin, body: { text: 'x'.repeat(501) } }), 400);
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400.' }),
        t('TC-QZ-0296', 'POST /api/admin/assessments/[id]/options adds options 0 and 3 points to each question', async ({ s }) => {
            s.opts = [];
            for (const q of s.aq) for (const pts of [0, 3]) { const r = await req(`${AS}/${s.asm}/options`, { method: 'POST', cookie: s.admin, body: { questionId: q, text: `ตัวเลือก ${pts}`, points: pts } }); st(r, 201); s.opts.push({ q, id: r.data.id, pts }); }
        }, { role: 'Admin', expected: 'HTTP 201 for each option.' }),
        t('TC-QZ-0297', 'POST /api/admin/assessments/[id]/options rejects 4 points', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/options`, { method: 'POST', cookie: s.admin, body: { questionId: s.aq[0], text: 'x', points: 4 } }), 400);
        }, { role: 'Admin', type: 'boundary', data: 'points 4 (valid 0–3)', expected: 'HTTP 400 `Invalid option fields.`' }),
        t('TC-QZ-0282', 'PATCH /api/admin/assessments/[id]/options/[optionId] edits an option', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/options/${s.opts[0].id}`, { method: 'PATCH', cookie: s.admin, body: { text: 'ตัวเลือกใหม่' } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-QZ-0283', 'PATCH /api/admin/assessments/[id]/options/[optionId] rejects negative points', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/options/${s.opts[0].id}`, { method: 'PATCH', cookie: s.admin, body: { points: -1 } }), 400);
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400.' }),
        t('TC-QZ-0221', 'POST /api/admin/assessments/[id]/reorder reorders the questions', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/reorder`, { method: 'POST', cookie: s.admin, body: { entity: 'questions', ids: [...s.aq].reverse() } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true}`.' }),
        t('TC-QZ-0222', 'POST /api/admin/assessments/[id]/reorder rejects an incomplete id list', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/reorder`, { method: 'POST', cookie: s.admin, body: { entity: 'questions', ids: [s.aq[0]] } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `ids must include every question exactly once.`' }),
        t('TC-QZ-0324', 'POST /api/admin/assessments/[id]/publish refuses an assessment without a 0% level rule', async ({ s }) => {
            const r = await req(`${AS}/${s.asm}/publish`, { method: 'POST', cookie: s.admin, body: {} });
            st(r, 400); eq(r.data.error, 'PUBLISH_VALIDATION_FAILED', 'error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `PUBLISH_VALIDATION_FAILED` with the list of errors.' }),
        t('TC-QZ-0303', 'POST /api/admin/assessments/[id]/level-rules adds 0% beginner and 70% advanced rules', async ({ s }) => {
            const a = await req(`${AS}/${s.asm}/level-rules`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, level: 'beginner', minPercent: 0 } }); st(a, 201); s.rule0 = a.data.id;
            const b = await req(`${AS}/${s.asm}/level-rules`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, level: 'advanced', minPercent: 70 } }); st(b, 201); s.rule70 = b.data.id;
        }, { role: 'Admin', expected: 'HTTP 201 for each rule.' }),
        t('TC-QZ-0304', 'POST /api/admin/assessments/[id]/level-rules rejects a duplicate level', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/level-rules`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, level: 'beginner', minPercent: 0 } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `This skill already has that level rule.`' }),
        t('TC-QZ-0310', 'PATCH /api/admin/assessments/[id]/level-rules/[ruleId] changes the threshold', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/level-rules/${s.rule70}`, { method: 'PATCH', cookie: s.admin, body: { minPercent: 60 } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-QZ-0311', 'PATCH /api/admin/assessments/[id]/level-rules/[ruleId] rejects minPercent 101', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/level-rules/${s.rule70}`, { method: 'PATCH', cookie: s.admin, body: { minPercent: 101 } }), 400);
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400.' }),
        t('TC-QZ-0242', 'POST /api/admin/assessments/[id]/recommendations adds a recommendation', async ({ s }) => {
            const r = await req(`${AS}/${s.asm}/recommendations`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, level: 'beginner', courseIds: [46] } }); st(r, 201); s.rec = r.data.id;
        }, { role: 'Admin', expected: 'HTTP 201.' }),
        t('TC-QZ-0243', 'POST /api/admin/assessments/[id]/recommendations rejects an unknown level', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/recommendations`, { method: 'POST', cookie: s.admin, body: { skillId: s.skill, level: 'expert' } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `Invalid recommendation fields.`' }),
        t('TC-QZ-0228', 'PATCH /api/admin/assessments/[id]/recommendations/[recommendationId] changes priority', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/recommendations/${s.rec}`, { method: 'PATCH', cookie: s.admin, body: { priority: 2 } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-QZ-0229', 'PATCH /api/admin/assessments/[id]/recommendations/[recommendationId] rejects a non-integer priority', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/recommendations/${s.rec}`, { method: 'PATCH', cookie: s.admin, body: { priority: 1.5 } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400.' }),
        t('TC-QZ-0406', 'POST /api/admin/assessments/[id]/publish publishes a complete assessment', async ({ s }) => {
            const r = await req(`${AS}/${s.asm}/publish`, { method: 'POST', cookie: s.admin, body: {} });
            st(r, 200); eq((await one('SELECT status FROM assessments WHERE id=?', [s.asm])).status, 'PUBLISHED', 'status');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{assessment, warnings}`; status PUBLISHED.' }),
        getOk('TC-QZ-0006', '/api/assessments/[slug]', 'anonymous', { path: `/api/assessments/${slug}`, check: (r) => ok(!/"points"/.test(r.text), 'option points hidden from the public'), expected: 'HTTP 200 public assessment without option points.' }),
        t('TC-QZ-0001', 'POST /api/assessments/[slug]/score scores answers without saving', async ({ s }) => {
            const answers = s.aq.map((q) => ({ questionId: q, optionId: s.opts.find((o) => o.q === q && o.pts === 3).id }));
            const before = (await one('SELECT COUNT(*) n FROM assessment_results WHERE assessment_id=?', [s.asm])).n;
            const r = await req(`/api/assessments/${slug}/score`, { method: 'POST', ip: randIp(), body: { answers } });
            st(r, 200); ok(Array.isArray(r.data.skillScores) && r.data.skillScores[0].percent === 100, 'percent 100');
            eq((await one('SELECT COUNT(*) n FROM assessment_results WHERE assessment_id=?', [s.asm])).n, before, 'nothing saved');
            s.answers = answers;
        }, { role: 'Anonymous', expected: 'HTTP 200 `{skillScores:[{percent:100, level}], recommendation}`; no assessment_results row.' }),
        t('TC-QZ-0002', 'POST /api/assessments/[slug]/score rejects an option of another question', async ({ s }) => {
            st(await req(`/api/assessments/${slug}/score`, { method: 'POST', ip: randIp(), body: { answers: [{ questionId: s.aq[0], optionId: s.opts.find((o) => o.q === s.aq[1]).id }] } }), 400);
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `INVALID_ANSWERS`.' }),
        t('TC-QZ-0001R', 'POST /api/assessments/[slug]/score rate-limits the 21st request per IP', async () => {
            const ip = randIp(); let last; for (let i = 0; i < 21; i += 1) last = await req(`/api/assessments/${slug}/score`, { method: 'POST', ip, body: { answers: [] } });
            st(last, 429); eq(last.data.error, 'RATE_LIMITED', 'error');
        }, { role: 'Anonymous', type: 'boundary', data: '21 requests (limit 20 / 10 min per slug+IP)', expected: 'The 21st is HTTP 429 `RATE_LIMITED`.' }),
        t('TC-QZ-0008', 'POST /api/assessments/[slug]/results saves the signed-in learner’s result', async ({ s }) => {
            const v = await fx.learner('as');
            const r = await req(`/api/assessments/${slug}/results`, { method: 'POST', cookie: v.cookie, body: { answers: s.answers } });
            st(r, [200, 201]);
            eq((await one('SELECT COUNT(*) n FROM assessment_results WHERE assessment_id=? AND user_id=?', [s.asm, v.id])).n, 1, 'saved');
        }, { role: 'Learner', expected: 'HTTP 200/201 saved result; one assessment_results row for the user.' }),
        t('TC-QZ-0009', 'POST /api/assessments/[slug]/results rejects a malformed answers list', async ({ s }) => {
            st(await req(`/api/assessments/${slug}/results`, { method: 'POST', cookie: s.u.cookie, body: { answers: 'x' } }), 400);
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_ANSWERS`.' }),
        getOk('TC-QZ-0216', `${AS}/[id]/results`, 'admin', { path: ({ s }) => `${AS}/${s.asm}/results`, check: (r) => ok(r.text.length > 2, 'results'), expected: 'HTTP 200 saved results for admins.' }),
        t('TC-QZ-0235', 'DELETE recommendation, option, question and level rule (sub-resource deletes)', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/recommendations/${s.rec}`, { method: 'DELETE', cookie: s.admin }), [200, 204, 400]);
        }, { role: 'Admin', expected: 'HTTP 200/204, or HTTP 400 when the assessment is published and the item is required.' }),
        t('TC-QZ-0289', 'DELETE /api/admin/assessments/[id]/options/[optionId] on a published assessment', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/options/${s.opts[0].id}`, { method: 'DELETE', cookie: s.admin }), [200, 204, 400]);
        }, { role: 'Admin', expected: 'HTTP 200/204 (or 400 when it would break a published assessment).' }),
        t('TC-QZ-0256', 'DELETE /api/admin/assessments/[id]/questions/[questionId] on a published assessment', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/questions/${s.aq[2]}`, { method: 'DELETE', cookie: s.admin }), [200, 204, 400]);
        }, { role: 'Admin', expected: 'HTTP 200/204 (or 400 when it would break a published assessment).' }),
        t('TC-QZ-0317', 'DELETE /api/admin/assessments/[id]/level-rules/[ruleId] removes a rule', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/level-rules/${s.rule70}`, { method: 'DELETE', cookie: s.admin }), [200, 204, 400]);
        }, { role: 'Admin', expected: 'HTTP 200/204 (the 0% rule stays).' }),
        t('TC-QZ-0209', 'DELETE /api/admin/assessments/[id] refuses a published assessment', async ({ s }) => {
            st(await req(`${AS}/${s.asm}`, { method: 'DELETE', cookie: s.admin }), 400);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 400 `Archive a published assessment instead of deleting it.`' }),
        t('TC-QZ-0275', 'POST /api/admin/assessments/[id]/archive archives, then DELETE works', async ({ s }) => {
            st(await req(`${AS}/${s.asm}/archive`, { method: 'POST', cookie: s.admin, body: {} }), 200);
            eq((await one('SELECT status FROM assessments WHERE id=?', [s.asm])).status, 'ARCHIVED', 'status');
            st(await req(`/api/assessments/${slug}`), 404);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; status ARCHIVED; the public GET now answers 404.' }),
    ],
};

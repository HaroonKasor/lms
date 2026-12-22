/*
 * QA round 3: can an instructor bind a quiz from a course they do not own as their round's exam set?
 * Admin creates a draft course (admin-owned) + a bank quiz on it; demo-instructor (owner of course 252)
 * PATCHes round 252 exam.examSetId to that quiz. The round is restored to examSetId 2 afterwards.
 * Run from next-lms/: node e2e/qa-round3/examset-gap.qa.mjs
 */
import { check, note, summary, req, session, errCode, uniq } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
const admin = await session('demo-admin'); const instr = await session('demo-instructor');
const cat = (await withDb((c) => c.query("SELECT id FROM categories WHERE code='DEMO-OFFICE'")))[0].id;
const draft = await req('/api/admin/courses/draft', { method: 'POST', cookie: admin, body: { courseCode: `QA-R3-${uniq()}`, title: 'QA-R3 admin-owned draft', titleEn: 'QA R3 admin draft', categoryId: cat, type: 'CLASSROOM' } });
const draftId = draft.data?.course?.id ?? draft.data?.id;
note('admin draft course', `${draft.status} ${errCode(draft) || ''} ${draft.data?.error?.field || ''} id=${draftId}`);
const qz = await req('/api/admin/question-bank/quizzes', { method: 'POST', cookie: admin, body: { courseId: draftId, title: 'QA-R3 foreign quiz', passingScore: 50, status: 'published', rules: [{ bankId: 1, count: 1 }] } });
const quizId = qz.data?.quiz?.id;
note('admin quiz', `${qz.status} ${errCode(qz) || ''} id=${quizId}`);
const cur = await withDb((c) => c.query('SELECT exam_config FROM cohorts WHERE id=252'));
const exam = typeof cur[0].exam_config === 'string' ? JSON.parse(cur[0].exam_config) : cur[0].exam_config;
const bind = await req('/api/admin/courses/252/rounds/252', { method: 'PATCH', cookie: instr, body: { exam: { ...exam, examSetId: quizId } } });
const after = await withDb((c) => c.query('SELECT exam_config FROM cohorts WHERE id=252'));
check('instructor cannot bind another owner\'s quiz as exam set', bind.status >= 400, `${bind.status} ${errCode(bind) || ''} ${bind.data?.error?.field || ''} stored=${JSON.stringify(after[0].exam_config).slice(0, 80)}`);
if (bind.status < 400) {
  const back = await req('/api/admin/courses/252/rounds/252', { method: 'PATCH', cookie: admin, body: { exam } });
  note('restored round 252 exam config', `${back.status} ${errCode(back) || ''}`);
}
// Second probe: a NEW round (no attempts, so no EXAM_SET_LOCKED) created by the owner instructor.
{
  const { uniq: u } = await import('../qa-round2/lib.mjs');
  const d = (days) => new Date(Date.now() + days * 864e5).toISOString();
  const r = await req('/api/admin/courses/252/rounds', { method: 'POST', cookie: instr, body: { code: `QA-R3-EX-${u()}`, name: 'QA r3 exam round', detail: '<p>qa</p>', registrationStart: d(-1), registrationEnd: d(5), learningStart: d(-1), learningEnd: d(30), status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none', exam: { ...exam, examSetId: quizId } } });
  const rid = r.data?.round?.id ?? r.data?.id;
  console.log(`${r.status < 400 ? 'FAIL' : 'PASS'} new round with a foreign exam set refused :: ${r.status} ${errCode(r) || ''} ${r.data?.error?.field || ''} round=${rid}`);
  if (rid) { const del = await req(`/api/admin/courses/252/rounds/${rid}`, { method: 'DELETE', cookie: admin }); console.log(`INFO deleted QA round ${rid} :: ${del.status}`); }
}
console.log(`Created: draft course ${draftId}, quiz ${quizId}`);
process.exit(summary() ? 1 : 0);

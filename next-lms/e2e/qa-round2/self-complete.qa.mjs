/*
 * QA round 2 headline repro: a learner completes a course and gets a publicly verifiable certificate
 * with ONE request, without watching anything. Run from next-lms/: node e2e/qa-round2/self-complete.qa.mjs
 * Creates one qa-r2-cheat-* learner, an enrolment on course 54 and (if the bug is present) a certificate.
 */
import { check, note, summary, req } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, enrol } from './fixtures.mjs';
const U = await makeLearner('cheat');
const e = await enrol(U.cookie, 54, 54);
const enr = (await withDb((c) => c.query('SELECT id FROM enrollments WHERE user_id=? AND course_id=54', [U.id])))[0];
const watched = (await withDb((c) => c.query('SELECT COALESCE(SUM(watched_seconds),0) s FROM media_progress WHERE user_id=?', [U.id])))[0].s;
const p = await req('/api/enrollments', { method: 'PATCH', cookie: U.cookie, body: { id: enr.id, status: 'COMPLETED' } });
note('PATCH /api/enrollments {id, status:"COMPLETED"}', `${p.status} status=${p.data?.enrollment?.status} progress=${p.data?.enrollment?.progress} watchedSeconds=${watched}`);
const certs = await req('/api/certificates', { cookie: U.cookie });
const list = certs.data?.certificates || certs.data?.items || certs.data || [];
const mine = (Array.isArray(list) ? list : []).find((c) => c.courseId === 54);
const v = mine?.verifyCode ? await req(`/api/certificates/verify/${mine.verifyCode}`) : null;
note('certificate', `${mine?.status} verify=${v?.status} ${JSON.stringify(v?.data || {}).slice(0, 140)}`);
check('learner cannot self-complete and obtain a valid certificate', !(mine?.status === 'issued' && v?.data?.status === 'valid'), `enrol=${e.status} patch=${p.status}`);
console.log(`user ${U.id}:${U.username}`);
process.exit(summary() ? 1 : 0);

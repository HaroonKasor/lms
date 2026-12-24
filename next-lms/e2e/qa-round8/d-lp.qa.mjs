/*
 * QA round 8 / D: lesson package answer/progress under concurrency (quick re-check).
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, ex, leaks, TAG } from './lib.mjs';

const code = (r) => r.data?.error?.code;
const admin = await mkUserLoggedIn('dadm', { roles: ['ADMIN'] });
const L = await mkUserLoggedIn('dl');
const L2 = await mkUserLoggedIn('dl2');
const outsider = await mkUserLoggedIn('dout');
const courseId = await mkCourse({ extra: { authoring_type: 'CLASSROOM' } });
const s = await req('/api/courses/sections', { method: 'POST', cookie: admin.cookie, body: { courseId, name: `${TAG} section`, sectionType: 'lesson', status: 'active', isPublic: true } });
const sectionId = Number(s.data?.section?.id);
const AP = '/api/admin/lesson-packages';
const pk = await req(AP, { method: 'POST', cookie: admin.cookie, body: { title: `${TAG} บทเรียน`, courseId } });
const pid = Number(pk.data?.package?.id ?? pk.data?.id);
const qp = await req(`${AP}/${pid}/pages`, { method: 'POST', cookie: admin.cookie, body: { type: 'quiz', questions: [{ type: 'single', question: 'ข้อ 1', options: ['ก', 'ข'], correctAnswers: ['ข'] }] } });
const pageId = Number((qp.data?.page ?? qp.data)?.id);
const pub = await req(`${AP}/${pid}/publish`, { method: 'POST', cookie: admin.cookie, body: {} });
const bind = await req('/api/courses/sections', { method: 'PUT', cookie: admin.cookie, body: { id: sectionId, name: 'race', lessonPackageId: pid } });
rec('D-00', 'setup section+package+bind', bind, sectionId > 0 && pid > 0 && pageId > 0 && pub.status === 200 && bind.status === 200, `s=${s.status} pk=${pk.status} qp=${qp.status} pub=${pub.status} bind=${bind.status} ${ex(bind, 80)}`);
const eid = await enrol(L.id, courseId);
const eid2 = await enrol(L2.id, courseId);

const ans = (u, body = { pageId, answer: ['ข'] }) => req(`/api/lesson-packages/${pid}/answer`, { method: 'POST', cookie: u?.cookie, body });
const prog = (u, body) => req(`/api/lesson-packages/${pid}/progress`, { method: 'PUT', cookie: u?.cookie, body });

let rs = await Promise.all(Array.from({ length: 10 }, (_, i) => ans(L, { pageId, answer: [i % 3 ? 'ข' : 'ก'] })));
const lp = await one('SELECT COUNT(*) n FROM lesson_progress WHERE user_id=? AND package_id=?', [L.id, pid]);
const lrn = await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [eid, sectionId]);
const st = rs.map((x) => `${x.status}${code(x) ? `:${code(x)}` : ''}`).reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
rec('D-01', '10 parallel answers by one learner', JSON.stringify(st), !rs.some((x) => x.status >= 500) && Number(lp.n) === 1 && Number(lrn.n) <= 1, `lesson_progress=${lp.n} learning_progress=${lrn.n} ${JSON.stringify(st)}`);
rs = await Promise.all(Array.from({ length: 10 }, (_, i) => prog(L2, { currentPage: (i % 2) + 1 })));
const st2 = rs.map((x) => `${x.status}${code(x) ? `:${code(x)}` : ''}`).reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
rec('D-02', '10 parallel progress PUTs by one learner', JSON.stringify(st2), !rs.some((x) => x.status >= 500), JSON.stringify(st2));
rs = await Promise.all([...Array.from({ length: 5 }, () => ans(L2)), ...Array.from({ length: 5 }, () => prog(L2, { currentPage: 1 }))]);
const lrn2 = await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [eid2, sectionId]);
const e2 = await one('SELECT status, progress_percent p FROM enrollments WHERE id=?', [eid2]);
rec('D-03', 'mixed parallel answer+progress', rs.map((x) => x.status).join(','), !rs.some((x) => x.status >= 500) && Number(lrn2.n) === 1, `learning_progress=${lrn2.n} enrolment=${JSON.stringify(e2)}`);
let r = await ans(outsider);
rec('D-04', 'not-enrolled learner answers', r, r.status === 403 || r.status === 404, ex(r, 100));
r = await ans(null);
rec('D-05', 'anonymous answers', r, r.status === 401, ex(r, 80));
r = await ans(L, { pageId: 'abc', answer: ['ข'] });
rec('D-06', 'answer bad pageId', r, r.status === 400 && !leaks(r), ex(r, 100));
r = await req('/api/lesson-packages/abc/answer', { method: 'POST', cookie: L.cookie, body: { pageId, answer: ['ข'] } });
rec('D-07', 'answer bad package id', r, [400, 404].includes(r.status) && !leaks(r), ex(r, 100));
r = await prog(L, { currentPage: -5 });
rec('D-08', 'progress negative page', r, r.status === 400 || r.status === 200, ex(r, 100));
r = await prog(L, { currentPage: 1, completed: 'yes' });
rec('D-09', 'progress completed as string', r, r.status === 400, ex(r, 100));
void sql;
saveResults('d-lp');

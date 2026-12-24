// QA round 10 / D2: does one learner's burst of 12 progress beacons starve other users (DB pool 10)?
// Also re-runs learner LEARNING PATCH cases on a course that has a section.
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, sql, one } from './lib.mjs';
const code = (r) => r.data?.error?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const owner = await mkUserLoggedIn('pown', { roles: ['INSTRUCTOR'] });
const mc = await mkMediaCourse({ createdBy: owner.id, items: 1 });
const c = await mkCourse({ createdBy: owner.id, mediaCourseId: mc.id });
const A = await mkUserLoggedIn('pa'); await enrol(A.id, c);
const B = await mkUserLoggedIn('pb'); await enrol(B.id, c);
const beacon = (L) => req('/api/media/progress', { method: 'POST', cookie: L.cookie, body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: 5, watchedDelta: 5 } });
const burst = Promise.all(Array.from({ length: 12 }, () => beacon(A)));
await new Promise((ok) => setTimeout(ok, 80));
const others = await Promise.all([req(`/api/media-courses/${mc.id}/player`, { cookie: B.cookie }), beacon(B), req('/api/catalog/courses'), req(`/api/users/profile`, { cookie: B.cookie })]);
const rs = await burst;
rec('D2-01', "learner A fires 12 parallel beacons; learner B's requests meanwhile", JSON.stringify(tally(rs)), others.every((r) => r.status === 200), `A=${JSON.stringify(tally(rs))} B: player=${others[0].status}/${Math.round(others[0].ms)}ms beacon=${others[1].status}${code(others[1]) ? ':' + code(others[1]) : ''}/${Math.round(others[1].ms)}ms catalog=${others[2].status}/${Math.round(others[2].ms)}ms profile=${others[3].status}/${Math.round(others[3].ms)}ms`);

// LEARNING PATCH on a course with one active section
const cL = await mkCourse({});
await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r10 lesson', 1, 'lesson', 1, 1)", [cL]);
const enr = async (eid) => one('SELECT status, started_at s, completed_at c FROM enrollments WHERE id=?', [eid]);
const patch = (L, body) => req('/api/enrollments', { method: 'PATCH', cookie: L.cookie, body });
for (const [id, status, startedAt] of [['D2-02', 'completed', '2026-12-01 08:00:00'], ['D2-03', 'in_progress', '2026-12-01 08:00:00'], ['D2-04', 'suspended', null]]) {
  const L = await mkUserLoggedIn(`p${id.slice(-1)}`);
  const eid = await enrol(L.id, cL, { status });
  await sql('UPDATE enrollments SET started_at=?, completed_at=? WHERE id=?', [startedAt, status === 'completed' ? '2026-12-02 08:00:00' : null, eid]);
  const before = await enr(eid);
  const r = await patch(L, { id: eid, status: 'LEARNING' });
  const after = await enr(eid);
  rec(id, `learner PATCH LEARNING on ${status} (course with a section)`, r, r.status < 500 && after.status === status && String(after.s) === String(before.s) && String(after.c) === String(before.c), `${r.status} ${code(r) || ''} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
}
const L = await mkUserLoggedIn('pf');
const eid = await enrol(L.id, cL, { status: 'enrolled' });
let r = await patch(L, { id: eid, status: 'LEARNING' });
const a1 = await enr(eid);
const rs2 = await Promise.all(Array.from({ length: 6 }, () => patch(L, { id: eid, status: 'LEARNING' })));
const a2 = await enr(eid);
rec('D2-05', 'first LEARNING sets startedAt; 6 parallel repeats keep it', `${r.status}`, r.status === 200 && a1.s && String(a1.s) === String(a2.s) && a2.status === 'in_progress' && !rs2.some((x) => x.status >= 500), `a1=${JSON.stringify(a1)} a2=${JSON.stringify(a2)} repeats=${JSON.stringify(tally(rs2))}`);
for (const [k, body] of [['06', { id: eid, status: 'COMPLETED' }], ['07', { id: eid, progress: 100 }]]) {
  r = await patch(L, body);
  rec(`D2-${k}`, `learner PATCH ${JSON.stringify(body).replace(/"id":\d+,?/, '')}`, r, r.status === 403 && (await enr(eid)).status === 'in_progress', `${code(r)}`);
}
saveResults('d2-pool');

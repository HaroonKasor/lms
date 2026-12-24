// QA round 8 / A3: anonymous preview clip vs media course window; staff stream preview of a future media course.
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, mkMediaCourse, mkMp4File, sql, one, day, ex } from './lib.mjs';
const cat = (await one('SELECT id FROM categories WHERE organization_id=8 AND is_active=1 ORDER BY id LIMIT 1')).id;
const owner = await mkUserLoggedIn('pown', { roles: ['INSTRUCTOR'] });
const assigned = await mkUserLoggedIn('pasg', { roles: ['INSTRUCTOR'] });
const admin = await mkUserLoggedIn('padm', { roles: ['ADMIN'] });
const mp4 = mkMp4File();
async function publicMediaCourse(window) {
  const mc = await mkMediaCourse({ createdBy: owner.id, items: 2, mp4File: mp4, ...window });
  const c = await mkCourse({ createdBy: owner.id, instructors: [assigned.id], mediaCourseId: mc.id, extra: { category_id: cat } });
  await sql("INSERT INTO cohorts (organization_id, course_id, name, status, start_at, end_at) VALUES (8, ?, 'qa-r8 round', 'open', ?, ?)", [c, day(-1), day(30)]);
  await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public, is_preview) VALUES (?, 'qa-r8 preview', 1, 'lesson', 1, 1, 1)", [c]);
  return { mc, c };
}
const open = await publicMediaCourse({});
const fut = await publicMediaCourse({ learningStart: day(5) });
const past = await publicMediaCourse({ learningEnd: day(-1) });
const s = (u, id) => req(`/api/media/stream/${id}`, { cookie: u?.cookie, headers: { range: 'bytes=0-3' } });
let r = await s(null, open.mc.itemIds[0]);
rec('A3-01', 'anon preview: first clip, open public course', r, r.status === 206, ex(r, 100));
r = await s(null, open.mc.itemIds[1]);
rec('A3-02', 'anon preview: second clip refused', r, r.status === 403, ex(r, 100));
r = await s(null, fut.mc.itemIds[0]);
rec('A3-03', 'anon preview: first clip, media course not started', r, r.status === 403, ex(r, 100));
r = await s(null, past.mc.itemIds[0]);
rec('A3-04', 'anon preview: first clip, media course ended', r, r.status === 403, ex(r, 100));
for (const [id, who, u] of [['A3-05', 'owner', owner], ['A3-06', 'assigned instructor', assigned], ['A3-07', 'admin', admin]]) {
  r = await s(u, fut.mc.itemIds[1]);
  rec(id, `staff stream preview of not-started media course: ${who}`, r, r.status === 206, ex(r, 100));
}
saveResults('a3-preview');

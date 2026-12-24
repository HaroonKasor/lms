// QA round 8 / A2: progress position overflow + report export scope.
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, sql, ex } from './lib.mjs';
const own = await mkUserLoggedIn('own2', { roles: ['INSTRUCTOR'] });
const other = await mkUserLoggedIn('oin2', { roles: ['INSTRUCTOR'] });
const l = await mkUserLoggedIn('lp2');
const mc = await mkMediaCourse({ createdBy: own.id, items: 2 });
const c = await mkCourse({ createdBy: own.id, mediaCourseId: mc.id });
await enrol(l.id, c);
for (const [id, pos] of [['A2-01', 2147483647], ['A2-02', 2147483648], ['A2-03', 1e308]]) {
  const r = await req('/api/media/progress', { cookie: l.cookie, method: 'POST', body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: pos, watchedDelta: 1 } });
  const row = (await sql('SELECT max_position_sec m, watched_seconds w, completed c FROM media_progress WHERE user_id=? AND media_item_id=?', [l.id, mc.itemIds[0]]))[0];
  rec(id, `progress position=${pos}`, r, r.status === 200 || r.status === 400, `${ex(r, 140)} | row=${JSON.stringify(row)}`);
}
const cOther = await mkCourse({ createdBy: other.id, instructors: [other.id] });
await enrol(l.id, cOther);
const own2 = await mkUserLoggedIn('asg2', { roles: ['INSTRUCTOR'] });
await mkCourse({ createdBy: own2.id, instructors: [own2.id] });
for (const fmt of ['csv', 'xlsx']) {
  const r = await req(`/api/admin/reports/learner-status/export?format=${fmt}&courseId=${cOther}`, { cookie: own2.cookie });
  const txt = r.buf ? r.buf.toString('latin1') : '';
  rec(`A2-EXP-${fmt}`, `export ${fmt} as instructor for unassigned course`, r, r.status === 403 || (r.status === 200 && !r.text.includes(l.username) && !r.text.includes('อาร์แปด lp')), `status ${r.status} len=${r.buf?.length} hasLearner=${r.text.includes(l.username) || r.text.includes('อาร์แปด lp')}`);
  void txt;
}
saveResults('a2-probe');

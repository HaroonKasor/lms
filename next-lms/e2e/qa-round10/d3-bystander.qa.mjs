/*
 * QA round 10 / D3: bystander latency with and without a single learner's 12-beacon burst
 * (3 trials each, fresh learner A per trial because of the 12/min per-user limit).
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, pct } from './lib.mjs';
const code = (r) => r.data?.error?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const owner = await mkUserLoggedIn('down', { roles: ['INSTRUCTOR'] });
const mc = await mkMediaCourse({ createdBy: owner.id, items: 1 });
const c = await mkCourse({ createdBy: owner.id, mediaCourseId: mc.id });
const B = await mkUserLoggedIn('dby'); await enrol(B.id, c);
const beacon = (L, pos = 5) => req('/api/media/progress', { method: 'POST', cookie: L.cookie, body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: pos, watchedDelta: 5 } });
const bReqs = () => Promise.all([req(`/api/media-courses/${mc.id}/player`, { cookie: B.cookie, xff: '203.0.113.191' }), req('/api/catalog/courses', { xff: '203.0.113.191' }), req('/api/users/profile', { cookie: B.cookie, xff: '203.0.113.191' })]);
const fmt = (o) => o.map((r) => `${r.status}/${Math.round(r.ms)}`).join(' ');
// warm-up
await bReqs();
const base = [];
for (let i = 0; i < 3; i++) { const o = await bReqs(); base.push(...o.map((r) => r.ms)); }
rec('D3-00', 'bystander baseline (player, catalog, profile) x3, no burst', Math.round(Math.max(...base)), true, `p50=${Math.round(pct(base, 0.5))} max=${Math.round(Math.max(...base))}ms`);
for (let t = 0; t < 3; t++) {
    const A = await mkUserLoggedIn(`da${t}`); await enrol(A.id, c);
    const burst = Promise.all(Array.from({ length: 12 }, (_, i) => beacon(A, 5 + i)));
    await new Promise((ok) => setTimeout(ok, 80));
    const o = await bReqs();
    const rs = await burst;
    const max = Math.max(...o.map((r) => r.ms));
    rec(`D3-0${t + 1}`, 'learner A 12 parallel beacons; bystander B meanwhile', Math.round(max), rs.every((r) => r.status < 500) && o.every((r) => r.status === 200) && max < 1500, `A=${JSON.stringify(tally(rs))} A max=${Math.round(Math.max(...rs.map((r) => r.ms)))}ms | B ${fmt(o)}`);
}
saveResults('d3-bystander');

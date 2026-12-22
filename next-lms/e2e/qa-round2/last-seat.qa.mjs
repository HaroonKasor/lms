/*
 * QA round 2: last-seat race. Admin creates a QA round with maxLearners 1 on course 46, then 5 fresh
 * learners enrol at the same instant through POST /api/enrollments and (separately) through QR POST.
 * Run from next-lms/: node e2e/qa-round2/last-seat.qa.mjs   (creates 2 rounds "QA-R2-…" + qa-r2-race* users)
 */
import { check, note, summary, req, session, errCode } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, enrol, createdUsers } from './fixtures.mjs';
const admin = await session('demo-admin');
const d = (days) => new Date(Date.now() + days * 864e5).toISOString();
async function round(tag) {
  const r = await req('/api/admin/courses/46/rounds', { method: 'POST', cookie: admin, body: { code: `QA-R2-${tag}-${Date.now() % 1e6}`, name: `QA race ${tag}`, detail: '<p>qa</p>', maxLearners: 1, registrationStart: d(-1), registrationEnd: d(5), learningStart: d(-1), learningEnd: d(30), status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none' } });
  const id = r.data?.round?.id ?? r.data?.id;
  note(`create round ${tag}`, `${r.status} ${errCode(r) || ''} id=${id}`);
  return id;
}
for (const via of ['api', 'qr']) {
  const rid = await round(via);
  if (!rid) continue;
  // Sequential: concurrent registration itself fails with 500 (see report), so build users one by one.
  const users = []; for (let i = 0; i < 5; i += 1) users.push(await makeLearner(`race${via}${i}`));
  let res;
  if (via === 'api') res = await Promise.all(users.map((u) => enrol(u.cookie, 46, rid)));
  else {
    const token = (await req(`/api/admin/courses/46/rounds/${rid}/qr`, { method: 'POST', cookie: admin, body: {} })).data?.token;
    res = await Promise.all(users.map((u) => req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: { 'sec-fetch-site': 'same-origin' }, body: { token } })));
  }
  const seated = (await withDb((c) => c.query("SELECT COUNT(*) n FROM enrollments WHERE cohort_id=? AND status IN ('enrolled','in_progress','pending','completed')", [rid])))[0].n;
  check(`last-seat race via ${via}: exactly 1 seated`, seated === 1, `${res.map((r) => `${r.status}${errCode(r) ? `:${errCode(r)}` : ''}`).join(',')} seated=${seated}`);
}
console.log('\nCreated users:', createdUsers.join(' '));
process.exit(summary() ? 1 : 0);

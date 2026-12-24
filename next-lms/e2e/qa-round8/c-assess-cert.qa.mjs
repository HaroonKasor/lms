/*
 * QA round 8 / C: assessment DELETE / publish guards (incl. lock races) and
 * certificate request approve/reject races.
 */
import { withDb } from '../phase7/lib/core.mjs';
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, ex, leaks, trackAssessment, TAG, RUN } from './lib.mjs';

const code = (r) => r.data?.error?.code;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const admin = await mkUserLoggedIn('cadm', { roles: ['ADMIN'] });
const instr = await mkUserLoggedIn('cins', { roles: ['INSTRUCTOR'] });
const learner = await mkUserLoggedIn('cl');
let n = 0;
async function mkAssessment(status = 'DRAFT') {
    n += 1;
    const r = await sql('INSERT INTO assessments (slug, title, status, updated_at) VALUES (?, ?, ?, NOW())', [`qa-r8-${RUN}-a${n}`, `${TAG} แบบประเมิน ${n}`, status]);
    trackAssessment(r.insertId);
    return Number(r.insertId);
}
const addResult = (aid, uid = learner.id) => sql("INSERT INTO assessment_results (assessment_id, user_id, answers, skill_scores, recommended_course_ids) VALUES (?, ?, '{}', '{}', '[]')", [aid, uid]);
const results = async (aid) => Number((await one('SELECT COUNT(*) n FROM assessment_results WHERE assessment_id=?', [aid])).n);
const exists = async (aid) => Boolean(await one('SELECT id FROM assessments WHERE id=?', [aid]));
const del = (aid, u = admin, extra = {}) => req(`/api/admin/assessments/${aid}`, { method: 'DELETE', cookie: u?.cookie, ...extra });

/* create through the API too */
let r = await req('/api/admin/assessments', { method: 'POST', cookie: admin.cookie, body: { slug: `qa-r8-${RUN}-api`, title: `${TAG} API` } });
const apiId = Number(r.data?.id ?? r.data?.assessment?.id);
if (apiId) trackAssessment(apiId);
rec('C-01', 'admin creates assessment via API', r, r.status === 201 && apiId > 0, ex(r, 100));

r = await req(`/api/admin/assessments/${apiId}/publish`, { method: 'POST', cookie: admin.cookie, body: {} });
rec('C-02', 'publish with zero skills', r, r.status === 400 && Array.isArray(r.data?.errors) && r.data.errors.some((e) => /ทักษะ/.test(e)) && (await one('SELECT status s FROM assessments WHERE id=?', [apiId])).s === 'DRAFT', ex(r, 200));
r = await req(`/api/admin/assessments/${apiId}/publish`, { method: 'POST', cookie: instr.cookie, body: {} });
rec('C-03', 'publish as instructor', r, r.status === 403, ex(r, 100));
r = await req('/api/admin/assessments/99999999/publish', { method: 'POST', cookie: admin.cookie, body: {} });
rec('C-04', 'publish missing', r, r.status === 404 && code(r) === 'ASSESSMENT_NOT_FOUND', ex(r, 100));
r = await req('/api/admin/assessments/abc/publish', { method: 'POST', cookie: admin.cookie, body: {} });
rec('C-05', 'publish id=abc', r, r.status === 404 && !leaks(r), ex(r, 100));

/* DELETE matrix */
let a = await mkAssessment('DRAFT');
r = await del(a, learner); rec('C-10', 'delete as learner', r, r.status === 403 && await exists(a), ex(r, 80));
r = await del(a, instr); rec('C-11', 'delete as instructor', r, r.status === 403 && await exists(a), ex(r, 80));
r = await del(a, null); rec('C-12', 'delete anonymous', r, r.status === 401 && await exists(a), ex(r, 80));
r = await req(`/api/admin/assessments/${a}`, { method: 'POST', cookie: instr.cookie, headers: { 'x-http-method-override': 'DELETE' }, body: {} });
rec('C-13', 'POST + X-HTTP-Method-Override DELETE as instructor', r, r.status !== 200 && await exists(a), `status ${r.status}`);
r = await req(`/api/admin/assessments/${a}/`, { method: 'DELETE', cookie: instr.cookie });
rec('C-14', 'trailing slash DELETE as instructor', r, r.status !== 200 && await exists(a), `status ${r.status}`);
r = await del(a); rec('C-15', 'delete DRAFT without results', r, r.status === 200 && !(await exists(a)), ex(r, 80));
r = await del(a); rec('C-16', 'delete it again', r, r.status === 404 && code(r) === 'ASSESSMENT_NOT_FOUND', ex(r, 100));

a = await mkAssessment('DRAFT'); await addResult(a);
r = await del(a); rec('C-17', 'delete DRAFT with a result', r, r.status === 409 && code(r) === 'ASSESSMENT_IN_USE' && await exists(a) && await results(a) === 1, `${ex(r, 120)} results=${await results(a)}`);
for (const [id, st] of [['C-18', 'PUBLISHED'], ['C-19', 'ARCHIVED']]) {
    const x = await mkAssessment(st); await addResult(x);
    r = await del(x);
    rec(id, `delete ${st} with results`, r, r.status === 409 && code(r) === 'ASSESSMENT_IN_USE' && await exists(x) && await results(x) === 1, `${ex(r, 120)} results=${await results(x)}`);
    const y = await mkAssessment(st);
    r = await del(y);
    rec(`${id}b`, `delete ${st} without results`, r, r.status === 409 && code(r) === 'ASSESSMENT_IN_USE' && await exists(y), ex(r, 100));
}
for (const [id, v, want] of [['C-20', 'abc', 404], ['C-21', '0', 404], ['C-22', '-1', 404], ['C-23', '1e3', 404], ['C-24', '9'.repeat(30), 404], ['C-25', '99999999', 404], ['C-26', '1%27%20OR%201%3D1', 404]]) {
    r = await del(v);
    rec(id, `delete id=${v.slice(0, 14)}`, r, r.status === want && code(r) === 'ASSESSMENT_NOT_FOUND' && !leaks(r), ex(r, 100));
}

/* race 1: an uncommitted result insert holds the parent; DELETE must wait and then refuse */
a = await mkAssessment('DRAFT');
let delRes;
await withDb(async (c) => {
    await c.beginTransaction();
    await c.query("INSERT INTO assessment_results (assessment_id, user_id, answers, skill_scores, recommended_course_ids) VALUES (?, ?, '{}', '{}', '[]')", [a, learner.id]);
    const p = del(a);
    await sleep(1500);
    await c.commit();
    delRes = await p;
});
rec('C-30', 'DELETE racing an uncommitted result insert', delRes, delRes.status === 409 && code(delRes) === 'ASSESSMENT_IN_USE' && await exists(a) && await results(a) === 1, `${ex(delRes, 100)} took=${Math.round(delRes.ms)}ms results=${await results(a)}`);

/* race 2: DELETE holds the row lock; a concurrent insert must fail (FK) or land before */
a = await mkAssessment('DRAFT');
let insertErr = null; let delRes2;
await withDb(async (c) => {
    await c.beginTransaction();
    await c.query('SELECT status FROM assessments WHERE id=? FOR UPDATE', [a]);
    const p = del(a);
    await sleep(800);
    await c.query("INSERT INTO assessment_results (assessment_id, user_id, answers, skill_scores, recommended_course_ids) VALUES (?, ?, '{}', '{}', '[]')", [a, learner.id]);
    await c.commit();
    delRes2 = await p;
}).catch((e) => { insertErr = e.code; });
rec('C-31', 'DELETE after another tx locked the row and inserted a result', delRes2 || {}, delRes2?.status === 409 && await exists(a) && await results(a) === 1, `${ex(delRes2, 100)} err=${insertErr} results=${await results(a)}`);

/* race 3: 20 x (insert result || DELETE) on fresh drafts: never a deleted assessment with an orphaned result loss */
let lost = 0; let both = 0; const tallies = {};
for (let i = 0; i < 20; i += 1) {
    const x = await mkAssessment('DRAFT');
    const [dr, ir] = await Promise.all([del(x), addResult(x).then(() => 'ins').catch((e) => e.code || 'err')]);
    const k = `${dr.status}/${ir}`; tallies[k] = (tallies[k] || 0) + 1;
    const ex2 = await exists(x); const rc = await results(x);
    if (ir === 'ins' && !ex2) lost += 1; // result accepted and then deleted with the parent
    if (dr.status === 200 && ex2) both += 1;
}
rec('C-32', '20 races DELETE vs result insert: a committed result is never deleted', lost, lost === 0 && both === 0, JSON.stringify(tallies));

/* two parallel DELETEs of one draft */
a = await mkAssessment('DRAFT');
const pair = await Promise.all([del(a), del(a), del(a)]);
const st = pair.map((x) => x.status).sort().join(',');
rec('C-33', '3 parallel DELETEs of one draft', st, st === '200,404,404', st);

/* PATCH input hardening */
a = await mkAssessment('DRAFT');
for (const [id, body, want] of [
    ['C-40', { description: 'ก'.repeat(22000) }, 400],
    ['C-41', { slug: `qa-r8-${RUN}-api` }, 400],
    ['C-42', { estimatedMinutes: '5' }, 400],
    ['C-43', { title: ['x'] }, 400],
    ['C-44', { estimatedMinutes: 5.5 }, 400],
    ['C-45', { title: `${TAG} ok` }, 200],
]) {
    r = await req(`/api/admin/assessments/${a}`, { method: 'PATCH', cookie: admin.cookie, body });
    rec(id, `PATCH ${JSON.stringify(body).slice(0, 40)}`, r, r.status === want && !leaks(r), ex(r, 100));
}

/* ------------------------------------------------- certificate requests */
const C = '/api/admin/courses/certificates';
const course = await mkCourse({ extra: { authoring_certificate: 'issue', has_certificate: 1, certificate_mode: 'manual' } });
async function mkRequest() {
    const u = await sql("INSERT INTO users (username, email, password_hash, status, email_verified) VALUES (?, ?, '!', 'active', 1)", [`qa-r8-${RUN}-cr${++n}`, `qa-r8-${RUN}-cr${n}@example.test`]);
    const uid = Number(u.insertId);
    const { state, saveState } = await import('./lib.mjs');
    state.users.push(uid); saveState();
    await sql('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?, ?, ?)', [uid, 'คิวเอ', `ใบรับรอง ${n}`]);
    await sql("INSERT INTO organization_users (organization_id, user_id, status) VALUES (8, ?, 'active')", [uid]);
    const eid = await enrol(uid, course, { status: 'completed' });
    const cr = await sql("INSERT INTO certificate_requests (enrollment_id, status) VALUES (?, 'pending')", [eid]);
    return { id: Number(cr.insertId), eid };
}
const certCount = async (eid) => Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [eid])).n);
const status = async (id) => (await one('SELECT status s FROM certificate_requests WHERE id=?', [id]))?.s;
const decide = (body, u = admin) => req(C, { method: 'PATCH', cookie: u?.cookie, body });

let bad = 0; const ct = {};
for (let i = 0; i < 6; i += 1) {
    const q = await mkRequest();
    const [ap, rj] = await Promise.all([decide({ requestId: q.id, decision: 'approved' }), decide({ requestId: q.id, decision: 'rejected' })]);
    const s = await status(q.id); const cc = await certCount(q.eid);
    const winners = [ap, rj].filter((x) => x.status === 200).length;
    const loser = [ap, rj].find((x) => x.status !== 200);
    const k = `ap=${ap.status} rj=${rj.status} -> ${s} certs=${cc}`; ct[k] = (ct[k] || 0) + 1;
    const consistent = winners === 1 && loser?.status === 409 && code(loser) === 'CERTIFICATE_REQUEST_DECIDED' && ((s === 'approved' && cc === 1 && ap.status === 200) || (s === 'rejected' && cc === 0 && rj.status === 200));
    if (!consistent) bad += 1;
}
rec('C-50', '6 x concurrent approve vs reject on one pending request', bad, bad === 0, JSON.stringify(ct));
let q = await mkRequest();
const five = await Promise.all(Array.from({ length: 5 }, () => decide({ requestId: q.id, decision: 'approved' })));
const fs5 = five.map((x) => `${x.status}${code(x) ? `:${code(x)}` : ''}`).sort().join(',');
rec('C-51', '5 concurrent approvals of one request', fs5, five.filter((x) => x.status === 200).length === 1 && await certCount(q.eid) === 1, `${fs5} certs=${await certCount(q.eid)}`);
r = await decide({ requestId: q.id, decision: 'rejected' });
rec('C-52', 'reject an approved request', r, r.status === 409 && code(r) === 'CERTIFICATE_REQUEST_DECIDED' && await status(q.id) === 'approved' && await certCount(q.eid) === 1, ex(r, 120));
// Batch races in opposite order: no deadlock / 500, every request decided once.
const qa = await mkRequest(); const qb = await mkRequest(); const qc = await mkRequest();
const [b1, b2] = await Promise.all([
    decide({ requestIds: [qa.id, qb.id, qc.id], decision: 'approved' }),
    decide({ requestIds: [qc.id, qb.id, qa.id], decision: 'rejected' }),
]);
const sts = [await status(qa.id), await status(qb.id), await status(qc.id)];
const certs = (await certCount(qa.eid)) + (await certCount(qb.eid)) + (await certCount(qc.eid));
rec('C-53', 'opposite-order batch approve vs reject', `${b1.status}/${b2.status}`, [b1.status, b2.status].sort().join(',') === '200,409' && new Set(sts).size === 1 && certs === (sts[0] === 'approved' ? 3 : 0), `b1=${b1.status} ${code(b1) || ''} b2=${b2.status} ${code(b2) || ''} statuses=${sts} certs=${certs}`);
// Partially decided batch: whole batch must roll back.
const qd = await mkRequest(); const qe = await mkRequest();
await decide({ requestId: qd.id, decision: 'rejected' });
r = await decide({ requestIds: [qe.id, qd.id], decision: 'approved' });
rec('C-54', 'batch with one already decided rolls back', r, r.status === 409 && await status(qe.id) === 'pending' && await certCount(qe.eid) === 0, `${ex(r, 100)} qe=${await status(qe.id)}`);

q = await mkRequest();
for (const [id, body, want, wcode] of [
    ['C-60', { requestId: q.id, decision: 'maybe' }, 400, 'INVALID_CERTIFICATE_DECISION'],
    ['C-61', { requestId: q.id }, 400, 'INVALID_CERTIFICATE_DECISION'],
    ['C-62', { requestId: 'abc', decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-63', { requestId: -1, decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-64', { requestId: 1.5, decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-65', { requestIds: [], decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-66', { requestIds: Array.from({ length: 201 }, (_, i) => i + 1), decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-67', { requestIds: 'abc', decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-68', { requestId: 99999999, decision: 'approved' }, 404, 'CERTIFICATE_REQUEST_NOT_FOUND'],
    ['C-69', { requestId: q.id, decision: 'approved', reason: 'x'.repeat(501) }, 400, 'INVALID_REASON'],
    ['C-70', { requestId: q.id, decision: 'approved', reason: { a: 1 } }, 400, 'INVALID_REASON'],
    ['C-71', { requestId: '9'.repeat(20), decision: 'approved' }, 400, 'INVALID_CERTIFICATE_REQUEST_IDS'],
    ['C-72', { requestId: q.id, decision: ['approved'] }, 400, 'INVALID_CERTIFICATE_DECISION'],
]) {
    r = await decide(body);
    rec(id, `PATCH cert ${JSON.stringify(body).slice(0, 50)}`, r, r.status === want && code(r) === wcode && !leaks(r), ex(r, 110));
}
rec('C-73', 'SQL: request still pending after bad inputs', await status(q.id), await status(q.id) === 'pending', '');
r = await decide({ requestIds: [String(q.id), q.id], decision: 'approved', reason: 'ผ่าน' });
rec('C-74', 'duplicate ids (string + number) decided once', r, r.status === 200 && await certCount(q.eid) === 1 && (r.data?.requests?.length ?? 1) === 1, ex(r, 140));
q = await mkRequest();
r = await decide({ requestId: q.id, decision: 'approved' }, instr);
rec('C-75', 'instructor decides', r, r.status === 403 && code(r) === 'COURSE_FORBIDDEN' && await status(q.id) === 'pending', ex(r, 100));
r = await decide({ requestId: q.id, decision: 'approved' }, learner);
rec('C-76', 'learner decides', r, r.status === 403 && await status(q.id) === 'pending', ex(r, 100));
r = await decide({ requestId: q.id, decision: 'approved' }, null);
rec('C-77', 'anonymous decides', r, r.status === 401 && await status(q.id) === 'pending', ex(r, 100));
r = await req(C, { cookie: instr.cookie });
rec('C-78', 'instructor lists requests', r, r.status === 403, ex(r, 100));
r = await req(C, { method: 'PATCH', cookie: admin.cookie, raw: 'requestId=1', headers: { 'content-type': 'text/plain' } });
rec('C-79', 'PATCH wrong content-type', r, [400, 415].includes(r.status) && !leaks(r), ex(r, 100));
r = await req(C, { method: 'PATCH', cookie: admin.cookie, raw: JSON.stringify({ requestId: q.id, decision: 'approved', pad: 'x'.repeat(1_100_000) }), headers: { 'content-type': 'application/json' } });
rec('C-80', 'PATCH 1.1 MB body', r, r.status === 413 && await status(q.id) === 'pending', ex(r, 100));
r = await req(C, { cookie: admin.cookie });
const leakUser = /passwordHash|password_hash|"email"/.test(r.text);
rec('C-81', 'admin list has no password/email fields', r, r.status === 200 && !leakUser, `len=${r.text.length}`);

saveResults('c-assess-cert');

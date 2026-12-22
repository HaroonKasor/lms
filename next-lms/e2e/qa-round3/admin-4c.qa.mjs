/*
 * QA round 3: 4b/4c admin endpoints — results reset scope, certificate requests key scan, round learners,
 * enrolment status (reason, instructor scope), batch dryRun (writes nothing), rounds seatsTaken/delete,
 * QR regenerate/revocation + course-QR ownership, enrolment-candidates, instructor-options, exam-set
 * binding across owners, categories (instructor powers, codes, reorder), course covers.
 * Run from next-lms/ (dev server on :3000):  node e2e/qa-round3/admin-4c.qa.mjs
 * Creates: qa-r2-* users (one promoted to INSTRUCTOR in the DB = "instructor 2", owns nothing),
 * a draft course "QA-R3-…" (admin-owned) with a bank quiz, QA rounds on course 46, a QA category.
 */
import { BASE, check, note, summary, req, session, login, errCode, sensitiveKeys, uniq } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { makeLearner, enrol, createdUsers, QA_PW } from '../qa-round2/fixtures.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const L = await makeLearner('a4c');
const I2u = await makeLearner('instr2');
await q('UPDATE user_roles SET role_id=37 WHERE user_id=?', [I2u.id]);
const I2 = (await login(I2u.username, QA_PW)).cookie;
const meI2 = await req('/api/auth/me', { cookie: I2 });
check('instructor 2 session is instructor', String(meI2.data?.user?.role).toLowerCase() === 'instructor', JSON.stringify(meI2.data?.user?.role));
const count = async (sql, p = []) => Number((await q(sql, p))[0].n);

// ---------------------------------------------------------------- results/reset (4c HIGH)
const X = await makeLearner('exam4c'); await enrol(X.cookie, 252, 252);
const xEnr = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=252', [X.id]))[0].id;
const reset = (cookie, course, round, body) => req(`/api/admin/courses/${course}/rounds/${round}/results/reset`, { method: 'POST', cookie, body });
for (const [label, cookie, c, rnd, body, ok] of [
    ['instructor 2 (not owner)', I2, 252, 252, { confirm: true, enrollmentId: xEnr }, [403, 404]],
    ['learner', L.cookie, 252, 252, { confirm: true, enrollmentId: xEnr }, [401, 403]],
    ['foreign enrolment (course 53 enrolment)', admin, 252, 252, { confirm: true, enrollmentId: 51 }, [404]],
    ['foreign exam set quiz 1', admin, 252, 252, { confirm: true, enrollmentId: xEnr, examSetId: 1 }, [404]],
    ['round of another course', admin, 252, 46, { confirm: true, enrollmentId: xEnr }, [404]],
    ['non-EXAM course', admin, 46, 46, { confirm: true, enrollmentId: xEnr }, [400, 404]],
    ['no confirm', admin, 252, 252, { enrollmentId: xEnr }, [400]],
    ['enrollmentId string', admin, 252, 252, { confirm: true, enrollmentId: String(xEnr) }, [400]],
    ['examSetId string', admin, 252, 252, { confirm: true, enrollmentId: xEnr, examSetId: '2' }, [400]],
    ['course id 252.0', admin, '252.0', 252, { confirm: true, enrollmentId: xEnr }, [404]],
]) {
    const r = await reset(cookie, c, rnd, body);
    check(`results/reset ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r)}`);
}
const okReset = await reset(admin, 252, 252, { confirm: true, enrollmentId: xEnr });
check('results/reset own enrolment (admin) -> 200', okReset.status === 200, `${okReset.status} ${errCode(okReset) || ''} ${JSON.stringify(okReset.data)}`);

// ---------------------------------------------------------------- certificate requests (admin/courses/certificates)
for (const [who, cookie] of [['admin', admin], ['instructor', instr], ['instructor 2', I2], ['learner', L.cookie]]) {
    const r = await req('/api/admin/courses/certificates?pageSize=100', { cookie });
    const keys = [...new Set([...sensitiveKeys(r.data)].map((k) => k.replace(/\[\]/g, '')))];
    if (who === 'learner') check('learner certificate requests -> 401/403', [401, 403].includes(r.status), `${r.status}`);
    else check(`${who} certificate requests: no sensitive keys`, r.status === 200 && keys.length === 0, `${r.status} keys=${keys.join(',')} n=${(r.data?.items || r.data?.requests || []).length}`);
    if (who === 'instructor 2') check('instructor 2 sees no requests of other owners', (r.data?.items || r.data?.requests || []).length === 0, `n=${(r.data?.items || r.data?.requests || []).length}`);
}
const anyReq = (await q('SELECT id FROM certificate_requests LIMIT 1'))[0];
if (anyReq) {
    const r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: I2, body: { requestId: anyReq.id, decision: 'reject', reason: 'x' } });
    check('instructor 2 cannot decide a foreign certificate request', [403, 404].includes(r.status), `${r.status} ${errCode(r)}`);
} else note('certificate_requests', 'none in DB; PATCH scope not exercised');

// ---------------------------------------------------------------- xAPI learner filter + resolveUser exact id
for (const qs of ['', '?userId=38', '?userId=38abc', '?actor=demo-learner', '?userId=3', '?scope=all']) {
    const r = await req(`/api/xapi/statements${qs}`, { cookie: L.cookie });
    const other = (JSON.stringify(r.data || {}).match(/mailto:[^"]+/g) || []).filter((m) => !m.includes(L.email) && !m.includes(L.username));
    check(`learner xAPI GET ${qs || '(none)'} returns no other actor`, other.length === 0, `${r.status} others=${[...new Set(other)].length}`);
}

// ---------------------------------------------------------------- round learners
const rl = await req('/api/admin/courses/53/rounds/53/learners?pageSize=100', { cookie: admin });
const rlKeys = [...new Set([...sensitiveKeys(rl.data)].map((k) => k.replace(/\[\]/g, '')))];
check('round learners admin 200, no email/hash/token keys', rl.status === 200 && !rlKeys.some((k) => /email|hash|token|password|phone/i.test(k)), `${rl.status} keys=${rlKeys.join(',')}`);
note('round learners item keys', Object.keys((rl.data?.items || rl.data?.learners || [])[0] || {}).join(','));
for (const qs of ['status=evil', 'page=0', 'pageSize=101', `q=${'x'.repeat(300)}`, 'q=%25%25']) {
    const r = await req(`/api/admin/courses/53/rounds/53/learners?${qs}`, { cookie: admin });
    note(`round learners ?${qs.slice(0, 20)}`, `${r.status} ${errCode(r) || ''} total=${r.data?.total}`);
}
const rlI2 = await req('/api/admin/courses/53/rounds/53/learners', { cookie: I2 });
check('instructor 2 round learners of foreign course -> 403/404', [403, 404].includes(rlI2.status), `${rlI2.status}`);

// ---------------------------------------------------------------- enrolment status
const P = await makeLearner('pend4c'); await enrol(P.cookie, 47, 47);
const pEnr = (await q('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=47', [P.id]))[0];
const st = (cookie, body) => req('/api/admin/enrollments/status', { method: 'PATCH', cookie, body });
for (const [label, cookie, body, ok] of [
    ['learner', L.cookie, { ids: [pEnr.id], status: 'enrolled' }, [401, 403]],
    ['instructor 2 foreign', I2, { ids: [pEnr.id], status: 'enrolled' }, [404, 403]],
    ['ids strings', admin, { ids: [String(pEnr.id)], status: 'enrolled' }, [400]],
    ['201 ids', admin, { ids: Array.from({ length: 201 }, (_, i) => i + 1), status: 'enrolled' }, [400]],
    ['unknown key', admin, { ids: [pEnr.id], status: 'enrolled', note: 1 }, [400]],
    ['reason 501', admin, { ids: [pEnr.id], status: 'rejected', reason: 'x'.repeat(501) }, [400]],
    ['reason control char', admin, { ids: [pEnr.id], status: 'rejected', reason: 'a\u0007b' }, [400]],
    ['bad status', admin, { ids: [pEnr.id], status: 'completed' }, [400]],
    ['mixed own + missing id', admin, { ids: [pEnr.id, 999999999], status: 'enrolled' }, [404]],
    ['owner instructor suspend (not allowed)', instr, { ids: [pEnr.id], status: 'suspended' }, [400, 403]],
]) {
    const r = await st(cookie, body);
    check(`enrolment status ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r)}`);
}
check('pending enrolment unchanged after refused calls', (await q('SELECT status FROM enrollments WHERE id=?', [pEnr.id]))[0].status === 'pending', 'checked');
const xss = '<img src=x onerror=alert(1)> เหตุผล';
const rej = await st(instr, { ids: [pEnr.id], status: 'rejected', reason: xss });
check('owner instructor rejects pending with reason', rej.status === 200 && rej.data?.updated === 1, `${rej.status} ${errCode(rej) || ''} ${JSON.stringify(rej.data)}`);
const lr = await req('/api/enrollments', { cookie: P.cookie });
const mine = (Array.isArray(lr.data) ? lr.data : lr.data?.enrollments || []).find((e) => e.id === pEnr.id || e.courseId === 47);
note('learner sees statusReason (stored raw; UI must escape)', JSON.stringify(mine?.statusReason));
check('learner list status REJECTED', mine?.status === 'REJECTED', mine?.status);
const aud = await req('/api/admin/audit?limit=100', { cookie: admin });
check('enrolment status change is audited', JSON.stringify(aud.data || {}).includes(`"entityId":${pEnr.id}`) || JSON.stringify(aud.data || {}).includes(`"entityId":"${pEnr.id}"`), `${aud.status}`);

// ---------------------------------------------------------------- batch dryRun
const B1 = await makeLearner('batch1'); const B2 = await makeLearner('batch2');
const before = { e: await count('SELECT COUNT(*) n FROM enrollments WHERE user_id IN (?,?)', [B1.id, B2.id]), n: await count('SELECT COUNT(*) n FROM notification_recipients WHERE user_id IN (?,?)', [B1.id, B2.id]) };
const dry = await req('/api/enrollments/batch', { method: 'POST', cookie: admin, body: { courseId: 46, cohortId: 46, userKeys: [B1.username, B2.email, 'qa-r2', 'nobody-x', 'demo-admin'], dryRun: true } });
const afterDry = { e: await count('SELECT COUNT(*) n FROM enrollments WHERE user_id IN (?,?)', [B1.id, B2.id]), n: await count('SELECT COUNT(*) n FROM notification_recipients WHERE user_id IN (?,?)', [B1.id, B2.id]) };
check('batch dryRun writes nothing (enrolments, notifications)', dry.status === 200 && JSON.stringify(before) === JSON.stringify(afterDry), `${dry.status} ${errCode(dry) || ''} ${JSON.stringify(before)}->${JSON.stringify(afterDry)} summary=${JSON.stringify(dry.data?.summary)}`);
note('batch dryRun rows', (dry.data?.rows || []).map((r) => `${r.key || r.userKey}:${r.status || r.result}`).join(' '));
check('batch: partial key "qa-r2" does not match anyone', !(dry.data?.rows || []).some((r) => (r.key || r.userKey) === 'qa-r2' && /ok|ready|enrol/i.test(String(r.status || r.result))), 'checked');
for (const [label, cookie, body, ok] of [['dryRun "true"', admin, { courseId: 46, cohortId: 46, userKeys: [B1.username], dryRun: 'true' }, [400]],
    ['instructor 2 on foreign course', I2, { courseId: 46, cohortId: 46, userKeys: [B1.username], dryRun: true }, [403, 404]],
    ['learner', L.cookie, { courseId: 46, cohortId: 46, userKeys: [B1.username], dryRun: true }, [401, 403]],
    ['round of other course', admin, { courseId: 46, cohortId: 53, userKeys: [B1.username], dryRun: true }, [404]]]) {
    const r = await req('/api/enrollments/batch', { method: 'POST', cookie, body });
    check(`batch ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r)}`);
}
const real = await req('/api/enrollments/batch', { method: 'POST', cookie: admin, body: { courseId: 46, cohortId: 46, userKeys: [B1.username, B2.email], dryRun: false } });
check('batch real run enrols 2', real.status === 200 && await count('SELECT COUNT(*) n FROM enrollments WHERE user_id IN (?,?) AND course_id=46', [B1.id, B2.id]) === 2, `${real.status} ${JSON.stringify(real.data?.summary)}`);

// ---------------------------------------------------------------- rounds: seatsTaken, delete with cancelled
const d = (days) => new Date(Date.now() + days * 864e5).toISOString();
const mk = await req('/api/admin/courses/46/rounds', { method: 'POST', cookie: admin, body: { code: `QA-R3-${uniq()}`, name: 'QA r3 round', detail: '<p>qa</p>', maxLearners: 3, registrationStart: d(-1), registrationEnd: d(5), learningStart: d(-1), learningEnd: d(30), status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none' } });
const rid = mk.data?.round?.id ?? mk.data?.id;
check('create QA round', mk.status === 201 && rid, `${mk.status} ${errCode(mk) || ''}`);
const R1 = await makeLearner('seat');
await enrol(R1.cookie, 46, rid);
const g1 = await req(`/api/admin/courses/46/rounds/${rid}`, { cookie: admin });
check('round seatsTaken counts the enrolment', (g1.data?.round?.seatsTaken ?? g1.data?.seatsTaken) === 1, `${g1.status} seatsTaken=${g1.data?.round?.seatsTaken ?? g1.data?.seatsTaken}`);
const delActive = await req(`/api/admin/courses/46/rounds/${rid}`, { method: 'DELETE', cookie: admin });
check('delete round with an active enrolment -> 409', delActive.status === 409, `${delActive.status} ${errCode(delActive)}`);
const rEnr = (await q('SELECT id FROM enrollments WHERE user_id=? AND cohort_id=?', [R1.id, rid]))[0].id;
await req(`/api/enrollments/${rEnr}/cancel`, { method: 'POST', cookie: R1.cookie });
const delOk = await req(`/api/admin/courses/46/rounds/${rid}`, { method: 'DELETE', cookie: admin });
const detached = (await q('SELECT cohort_id, status FROM enrollments WHERE id=?', [rEnr]))[0];
check('delete round with only cancelled enrolments -> 200, enrolment detached', delOk.status === 200 && detached.cohort_id === null, `${delOk.status} ${errCode(delOk) || ''} ${JSON.stringify(detached)}`);
const delI2 = await req('/api/admin/courses/46/rounds/46', { method: 'DELETE', cookie: I2 });
check('instructor 2 cannot delete a foreign round', [403, 404].includes(delI2.status), `${delI2.status}`);

// ---------------------------------------------------------------- QR regenerate / revocation / course QR ownership
const qa = (await req('/api/admin/courses/46/rounds/46/qr', { method: 'POST', cookie: admin })).data?.token;
const Q1 = await makeLearner('qrold');
const qb = await req('/api/admin/courses/46/rounds/46/qr', { method: 'POST', cookie: admin, body: { regenerate: true } });
const useOld = await req('/api/enroll/qr', { method: 'POST', cookie: Q1.cookie, headers: { origin: BASE }, body: { token: qa } });
check('old QR token refused after regenerate', useOld.status === 400 && errCode(useOld) === 'INVALID_QR_TOKEN', `${useOld.status} ${errCode(useOld)}`);
const useNew = await req('/api/enroll/qr', { method: 'POST', cookie: Q1.cookie, headers: { origin: BASE }, body: { token: qb.data?.token } });
check('new QR token works', useNew.status === 200, `${useNew.status} ${errCode(useNew)}`);
const qrI2 = await req('/api/admin/courses/46/rounds/46/qr', { method: 'POST', cookie: I2, body: { regenerate: true } });
check('instructor 2 cannot regenerate a foreign round QR', [403, 404].includes(qrI2.status), `${qrI2.status}`);
const cqrI2 = await req('/api/enrollments/qr-token', { method: 'POST', cookie: I2, body: { courseId: 46 } });
check('instructor 2 course QR on foreign course -> 403', cqrI2.status === 403, `${cqrI2.status} ${errCode(cqrI2)}`);
const cqr37 = await req('/api/enrollments/qr-token', { method: 'POST', cookie: instr, body: { courseId: 46 } });
note('owner course QR token', `${cqr37.status}`);
const qrBadBody = await req('/api/admin/courses/46/rounds/46/qr', { method: 'POST', cookie: admin, body: { regenerate: 'yes' } });
note('QR regenerate "yes" (string)', `${qrBadBody.status} ${errCode(qrBadBody) || ''}`);

// ---------------------------------------------------------------- enrolment candidates / instructor options
const cand = await req('/api/admin/courses/46/enrolment-candidates?pageSize=100', { cookie: admin });
const cKeys = [...new Set([...sensitiveKeys(cand.data)].map((k) => k.replace(/\[\]/g, '')))];
check('candidates: no email/hash/token keys', cand.status === 200 && !cKeys.some((k) => /email|hash|token|password|phone/i.test(k)), `${cand.status} keys=${cKeys.join(',')}`);
check('candidates exclude trashed/closed users', !JSON.stringify(cand.data || {}).match(/demo-(trashed|deleted|closed)/), 'checked');
for (const [label, cookie, ok] of [['instructor 2 foreign', I2, [403, 404]], ['learner', L.cookie, [401, 403]]]) {
    const r = await req('/api/admin/courses/46/enrolment-candidates', { cookie });
    check(`candidates ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status}`);
}
for (const qs of ['state=evil', 'pageSize=101', 'q=%25%25', 'groupId=abc']) {
    const r = await req(`/api/admin/courses/46/enrolment-candidates?${qs}`, { cookie: admin });
    note(`candidates ?${qs}`, `${r.status} ${errCode(r) || ''} total=${r.data?.total}`);
}
const io = await req('/api/admin/courses/instructor-options', { cookie: admin });
check('instructor-options admin: ids + names only', io.status === 200 && ![...sensitiveKeys(io.data)].length, `${io.status} keys=${Object.keys((io.data?.items || io.data?.instructors || [])[0] || {})}`);
const ioI2 = await req('/api/admin/courses/instructor-options', { cookie: I2 });
const ioList = ioI2.data?.items || ioI2.data?.instructors || [];
check('instructor-options instructor: only self', ioI2.status === 200 && ioList.length === 1 && ioList[0].id === I2u.id, `${ioI2.status} ${JSON.stringify(ioList).slice(0, 120)}`);
const ioL = await req('/api/admin/courses/instructor-options', { cookie: L.cookie });
check('instructor-options learner -> 401/403', [401, 403].includes(ioL.status), `${ioL.status}`);

// ---------------------------------------------------------------- exam sets: list scope + cross-owner binding
const es37 = await req('/api/admin/question-bank/exam-sets', { cookie: instr });
const esI2 = await req('/api/admin/question-bank/exam-sets', { cookie: I2 });
note('exam-sets demo-instructor', `${es37.status} ids=${(es37.data?.items || []).map((x) => x.id)}`);
check('exam-sets instructor 2 sees none', esI2.status === 200 && (esI2.data?.items || []).length === 0, `${esI2.status} ids=${(esI2.data?.items || []).map((x) => x.id)}`);
const cat = (await q("SELECT id FROM categories WHERE code='DEMO-OFFICE'"))[0].id;
const draft = await req('/api/admin/courses/draft', { method: 'POST', cookie: admin, body: { courseCode: `QA-R3-${uniq()}`, title: 'QA-R3 admin-owned draft', categoryId: cat, type: 'CLASSROOM' } });
const draftId = draft.data?.course?.id ?? draft.data?.id;
note('admin draft course', `${draft.status} ${errCode(draft) || ''} ${draft.data?.error?.field || ''} id=${draftId}`);
let foreignQuiz = null;
if (draftId) {
    const qz = await req('/api/admin/question-bank/quizzes', { method: 'POST', cookie: admin, body: { courseId: draftId, title: 'QA-R3 foreign quiz', passingScore: 50, status: 'published', rules: [{ bankId: 1, count: 1 }] } });
    foreignQuiz = qz.data?.quiz?.id;
    note('admin quiz on admin-owned draft', `${qz.status} ${errCode(qz) || ''} id=${foreignQuiz}`);
}
if (foreignQuiz) {
    const cur = await req('/api/admin/courses/252/rounds/252', { cookie: instr });
    const exam = cur.data?.round?.exam || cur.data?.round?.examConfig || cur.data?.exam;
    const bind = await req('/api/admin/courses/252/rounds/252', { method: 'PATCH', cookie: instr, body: { exam: { ...(exam || {}), examSetId: foreignQuiz } } });
    check('instructor cannot bind another owner\'s quiz as exam set (known gap)', bind.status >= 400, `${bind.status} ${errCode(bind) || ''} ${bind.data?.error?.field || ''}`);
    if (bind.status === 200) {
        const back = await req('/api/admin/courses/252/rounds/252', { method: 'PATCH', cookie: admin, body: { exam: { ...(exam || {}), examSetId: 2 } } });
        note('restored round 252 examSetId=2', `${back.status} ${errCode(back) || ''}`);
    }
}

// ---------------------------------------------------------------- categories
const cc = await req('/api/categories', { method: 'POST', cookie: admin, body: { name: 'หมวดทดสอบ คิวเอ' } });
const cId = cc.data?.category?.id ?? cc.data?.id;
const cCode = cc.data?.category?.code ?? cc.data?.code;
check('Thai category name gets CAT-xxxxxx code', [200, 201].includes(cc.status) && /^CAT-[A-Z0-9]{6}$/.test(String(cCode)), `${cc.status} ${errCode(cc) || ''} code=${cCode}`);
const part = await req(`/api/categories?id=${cId}`, { method: 'PUT', cookie: admin, body: { sortOrder: 5 } });
const afterPart = (await q('SELECT name, code, is_active FROM categories WHERE id=?', [cId]))[0];
check('partial PUT keeps name/code', part.status === 200 && afterPart?.code === cCode, `${part.status} ${errCode(part) || ''} ${JSON.stringify(afterPart)}`);
const instrEdit = await req(`/api/categories?id=${cId}`, { method: 'PUT', cookie: I2, body: { isActive: false } });
check('instructor 2 cannot deactivate an admin category (affects catalogue)', [403, 404].includes(instrEdit.status), `${instrEdit.status} ${errCode(instrEdit) || ''}`);
const instrDel = await req(`/api/categories?id=${cId}`, { method: 'DELETE', cookie: I2 });
check('instructor 2 cannot delete an admin category', [403, 404].includes(instrDel.status), `${instrDel.status} ${errCode(instrDel) || ''}`);
for (const [label, cookie, body, ok] of [['dup ids', admin, { ids: [cId, cId] }, [400]], ['foreign id', admin, { ids: [999999999] }, [400, 404]], ['string ids', admin, { ids: [String(cId)] }, [400]], ['learner', L.cookie, { ids: [cId] }, [401, 403]]]) {
    const r = await req('/api/categories/reorder', { method: 'PUT', cookie, body });
    check(`category reorder ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r)}`);
}
const inUse = await req(`/api/categories?id=${cat}`, { method: 'DELETE', cookie: admin });
check('delete category in use -> 409 CATEGORY_IN_USE', inUse.status === 409 && errCode(inUse) === 'CATEGORY_IN_USE', `${inUse.status} ${errCode(inUse)}`);
for (const [label, body] of [['name 500', { name: 'ก'.repeat(500) }], ['code dup DEMO-OFFICE', { name: 'x', code: 'DEMO-OFFICE' }], ['sortOrder "1"', { name: 'y', sortOrder: '1' }]]) {
    const r = await req('/api/categories', { method: 'POST', cookie: admin, body });
    check(`category POST rejects ${label}`, r.status === 400 || r.status === 409, `${r.status} ${errCode(r)}`);
}
const delC = await req(`/api/categories?id=${cId}`, { method: 'DELETE', cookie: admin });
note('cleanup QA category', `${delC.status}`);

// ---------------------------------------------------------------- covers
async function cover(bytes, type, name) {
    const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name);
    const r = await fetch(`${BASE}/api/admin/courses/cover`, { method: 'POST', headers: { cookie: admin }, body: fd });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, data: j };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
for (const [label, bytes, type, name] of [['HTML as png', Buffer.from('<html><script>alert(1)</script>'), 'image/png', 'x.png'], ['SVG', Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml', 'x.svg'], ['PNG bytes as jpeg', PNG, 'image/jpeg', 'x.jpg'], ['5 MB', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'image/png', 'x.png']]) {
    const r = await cover(bytes, type, name);
    check(`cover upload rejects ${label}`, r.status === 400 || r.status === 413, `${r.status} ${r.data?.error?.code}`);
}
const up = await cover(Buffer.concat([PNG, Buffer.alloc(64)]), 'image/png', 'ok.png');
note('valid cover upload (unreferenced)', `${up.status} ${up.data?.coverUrl}`);
if (up.data?.coverUrl) {
    const un = await req(up.data.coverUrl, { json: false });
    check('unreferenced upload is not served', un.status === 404, `${un.status}`);
}
const orgId = (await q("SELECT organization_id o FROM courses WHERE id=46"))[0].o;
for (const p of [`/api/course-covers/${orgId}/..%2F..%2F.env.local`, `/api/course-covers/${orgId}/%2e%2e%2f%2e%2e%2fpackage.json`, '/api/course-covers/..%2F..%2F/package.json', `/api/course-covers/${orgId}/x.svg`]) {
    const r = await req(p, { json: false });
    check(`cover route ${p.slice(18, 60)} -> 404`, r.status === 404 || r.status === 400, `${r.status} ${r.headers.get('content-type')}`);
}
const used = (await q("SELECT cover_image_path p FROM courses WHERE cover_image_path LIKE 'storage/course-covers/%' LIMIT 1"))[0];
if (used) {
    const r = await req(`/api/${used.p.replace('storage/', '')}`, { json: false });
    check('referenced cover served with sniffed type + nosniff', r.status === 200 && /^image\//.test(r.headers.get('content-type') || '') && r.headers.get('x-content-type-options') === 'nosniff', `${r.status} ${r.headers.get('content-type')}`);
} else note('referenced cover', 'no course uses an uploaded cover yet');

console.log(`\nCreated: draft course ${draftId} quiz ${foreignQuiz} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);

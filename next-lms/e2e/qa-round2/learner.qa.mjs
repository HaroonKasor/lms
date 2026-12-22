/*
 * QA round 2: certificates, enrolments (cancel/race/ROUND_FULL/self-complete/status mapping),
 * QR enrol, paths/start, player/media/progress/learning-time, notes/reviews IDOR.
 * Live HTTP against the dev server + local DB reads. Run from next-lms/:
 *   node e2e/qa-round2/learner.qa.mjs
 * Creates qa-r2-* learners and their enrolments; temporarily revokes certificate id 6
 * (demo-reviewer) and restores it in a finally block.
 */
import { check, note, summary, req, session, errCode, sensitiveKeys, sleep } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, enrol, createdUsers } from './fixtures.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const L1 = await session('demo-learner');      // 38: holds cert 1 (course 53), 2 (course 54), path cert 3
const L2 = await session('demo-learner-2');    // 39: holds cert 4 (course 53)
const R = await session('demo-reviewer');      // 40: assigned to path 1, holds cert 6
const certs = Object.fromEntries((await q('SELECT id, verify_code FROM certificates WHERE id IN (1,2,3,4,6)')).map((r) => [r.id, r.verify_code]));

// ================================================================ certificates
const list1 = await req('/api/certificates', { cookie: L1 });
const kinds = new Set((list1.data?.certificates || list1.data?.items || (Array.isArray(list1.data) ? list1.data : [])).map((c) => c.kind));
check('GET /api/certificates learner lists course+path kinds', list1.status === 200 && kinds.has('course') && kinds.has('path'), `${list1.status} kinds=${[...kinds]}`);
check('certificates list: no sensitive keys', ![...sensitiveKeys(list1.data)].length, [...sensitiveKeys(list1.data)].join(','));
const listOther = await req('/api/certificates?userId=39', { cookie: L1 });
const otherIds = JSON.stringify(listOther.data || {}).match(/"userId":(\d+)/g) || [];
check('learner ?userId=39 does not get 39 certificates', listOther.status === 403 || otherIds.every((m) => m.endsWith(':38')), `${listOther.status} ${[...new Set(otherIds)]}`);
for (const [who, cookie, code, expectOk] of [
    ['holder 38 course cert', L1, certs[1], true], ['other learner 39 on cert1', L2, certs[1], false], ['admin cert1', admin, certs[1], true],
    ['instructor (teaches 53) cert1', instr, certs[1], true], ['path cert holder 38', L1, certs[3], true], ['path co-assignee 40 on path cert', R, certs[3], false],
    ['instructor on PATH cert', instr, certs[3], false], ['learner 38 on cert 6 (40)', L1, certs[6], false],
]) {
    for (const ep of ['render-data', 'pdf']) {
        const r = await req(`/api/certificates/${encodeURIComponent(code)}/${ep}`, { cookie, json: ep !== 'pdf' });
        const ok = expectOk ? [200, 409, 503].includes(r.status) : [403, 404].includes(r.status);
        check(`cert ${ep}: ${who}`, ok, `${r.status} ${r.headers.get('content-type')} ${errCode(r) || ''}`);
        if (ep === 'render-data' && r.status === 200) note(`render-data keys (${who})`, Object.keys(r.data?.data || r.data || {}).join(','));
    }
}
const anonPdf = await req(`/api/certificates/${certs[1]}/pdf`, { json: false });
check('anonymous PDF -> 401', anonPdf.status === 401, `${anonPdf.status}`);
const v = await req(`/api/certificates/verify/${certs[6]}`);
check('verify issued shows holder', v.status === 200 && !!JSON.stringify(v.data).match(/holder/i), `${v.status} keys=${Object.keys(v.data?.certificate || v.data || {})}`);
check('verify: no sensitive keys', ![...sensitiveKeys(v.data)].length, [...sensitiveKeys(v.data)].join(','));
try {
    await q("UPDATE certificates SET status='revoked' WHERE id=6");
    const vr = await req(`/api/certificates/verify/${certs[6]}`);
    const holder = JSON.stringify(vr.data).match(/"holder\w*":\s*("[^"]*"|null)/i);
    check('verify revoked: no holder name', vr.status === 200 && (!holder || holder[1] === 'null' || holder[1] === '""'), `${vr.status} ${JSON.stringify(vr.data).slice(0, 200)}`);
    const pr = await req(`/api/certificates/${certs[6]}/pdf`, { cookie: R, json: false });
    check('revoked cert PDF by holder -> 409/404', pr.status === 409 || pr.status === 404, `${pr.status}`);
} finally { await q("UPDATE certificates SET status='issued' WHERE id=6"); }
for (const code of ['x', 'cert_', `${certs[6]}x`, certs[6].toUpperCase(), '../../etc/passwd', "cert_' OR '1'='1", 'a'.repeat(300)]) {
    const r = await req(`/api/certificates/verify/${encodeURIComponent(code)}`);
    check(`verify bad code ${code.slice(0, 16)} -> 404 NOT_FOUND`, r.status === 404 && errCode(r) === 'NOT_FOUND', `${r.status} ${errCode(r)}`);
}

// ================================================================ enrolments
const U = await makeLearner('enr');
const U2 = await makeLearner('enr2');
const e1 = await enrol(U.cookie, 46, 46);
check('enrol open round 46', e1.status === 200 && e1.data?.success, `${e1.status} ${errCode(e1)}`);
const e1b = await enrol(U.cookie, 46, 46);
check('enrol again -> 409 ALREADY_ENROLLED', e1b.status === 409, `${e1b.status} ${errCode(e1b)}`);
const full = await enrol(U.cookie, 48, 48);
check('enrol full round 48 -> 409 ROUND_FULL', full.status === 409 && errCode(full) === 'ROUND_FULL', `${full.status} ${errCode(full)}`);
const closed = await enrol(U.cookie, 49, 49);
check('enrol closed round -> 409 REGISTRATION_CLOSED', closed.status === 409 && errCode(closed) === 'REGISTRATION_CLOSED', `${closed.status} ${errCode(closed)}`);
const crossRound = await enrol(U.cookie, 47, 46);
check('enrol with round of another course -> 4xx', crossRound.status >= 400 && crossRound.status < 500, `${crossRound.status} ${errCode(crossRound)}`);
const forOther = await req('/api/enrollments', { method: 'POST', cookie: U.cookie, body: { courseId: 51, cohortId: 51, userId: 39 } });
check('learner enrols someone else -> 403', forOther.status === 403, `${forOther.status}`);
const nullCap = await enrol(U2.cookie, 46, 46);
check('null max_learners is not ROUND_FULL', nullCap.status === 200, `${nullCap.status} ${errCode(nullCap)}`);
const enrRow = (await q('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=46', [U.id]))[0];
const listE = await req('/api/enrollments', { cookie: U.cookie });
check('GET /api/enrollments no sensitive keys', ![...sensitiveKeys(listE.data)].length, [...sensitiveKeys(listE.data)].join(','));
const listOtherE = await req('/api/enrollments?userId=38', { cookie: U.cookie });
check('GET /api/enrollments?userId=38 as other learner -> 403', listOtherE.status === 403, `${listOtherE.status}`);

// Learner self-completion through the legacy PATCH (should never be client-controlled).
const U3 = await makeLearner('selfcomp');
const e3 = await enrol(U3.cookie, 50, 50);
const enr3 = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=50', [U3.id]))[0];
const selfComplete = await req('/api/enrollments', { method: 'PATCH', cookie: U3.cookie, body: { id: enr3?.id, status: 'COMPLETED' } });
const after3 = (await q('SELECT e.status, e.progress_percent p, (SELECT COUNT(*) FROM certificates c WHERE c.enrollment_id=e.id) certs FROM enrollments e WHERE e.id=?', [enr3?.id]))[0];
check('learner cannot PATCH own enrolment to COMPLETED', after3?.status !== 'completed', `enrol=${e3.status} patch=${selfComplete.status} db=${JSON.stringify(after3)}`);
const progJump = await req('/api/enrollments', { method: 'PATCH', cookie: U.cookie, body: { id: enrRow.id, progress: 99 } });
const afterP = (await q('SELECT progress_percent p FROM enrollments WHERE id=?', [enrRow.id]))[0];
note('learner PATCH progress 99 with no learning', `${progJump.status} db progress=${afterP?.p}`);

// REJECTED / SUSPENDED mapping + PATCH lock
const U4 = await makeLearner('status');
await enrol(U4.cookie, 46, 46); await enrol(U4.cookie, 47, 47);
const [r46, r47] = await Promise.all([46, 47].map(async (c) => (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [U4.id, c]))[0].id));
await q("UPDATE enrollments SET status='rejected' WHERE id=?", [r46]);
await q("UPDATE enrollments SET status='suspended' WHERE id=?", [r47]);
const l4 = await req('/api/enrollments', { cookie: U4.cookie });
const arr4 = Array.isArray(l4.data) ? l4.data : (l4.data?.enrollments || l4.data?.items || []);
const st = Object.fromEntries(arr4.map((e) => [e.id ?? e.enrollmentId, e.status]));
check('rejected maps to REJECTED', st[r46] === 'REJECTED', JSON.stringify(st));
check('suspended maps to SUSPENDED', st[r47] === 'SUSPENDED', JSON.stringify(st));
for (const [id, label] of [[r46, 'REJECTED'], [r47, 'SUSPENDED']]) {
    for (const body of [{ id, status: 'LEARNING' }, { id, progress: 50 }, { id, status: 'COMPLETED' }]) {
        const r = await req('/api/enrollments', { method: 'PATCH', cookie: U4.cookie, body });
        check(`learner PATCH ${label} ${JSON.stringify(body).slice(0, 40)} -> 409`, r.status === 409 && errCode(r) === 'INVALID_ENROLLMENT_STATUS', `${r.status} ${errCode(r)}`);
    }
    const c = await req(`/api/enrollments/${id}/cancel`, { method: 'POST', cookie: U4.cookie });
    check(`cancel ${label} -> 409 INVALID_ENROLLMENT_STATUS`, c.status === 409 && errCode(c) === 'INVALID_ENROLLMENT_STATUS', `${c.status} ${errCode(c)}`);
}
const reEnrolRejected = await enrol(U4.cookie, 46, 46);
note('re-enrol a REJECTED course via POST', `${reEnrolRejected.status} ${errCode(reEnrolRejected)} -> db=${(await q('SELECT status FROM enrollments WHERE id=?', [r46]))[0]?.status}`);
const qrSusp = await req('/api/enrollments', { method: 'POST', cookie: U4.cookie, body: { courseId: 47, cohortId: 47 } });
note('re-enrol a SUSPENDED course via POST', `${qrSusp.status} ${errCode(qrSusp)} -> db=${(await q('SELECT status FROM enrollments WHERE id=?', [r47]))[0]?.status}`);

// cancel: other user, bad ids, parallel
for (const id of ['0', 'abc', '1.5', '-3', '99999999']) {
    const r = await req(`/api/enrollments/${id}/cancel`, { method: 'POST', cookie: U.cookie });
    check(`cancel bad id ${id} -> 400/404`, r.status === 400 || r.status === 404, `${r.status} ${errCode(r)}`);
}
const cOther = await req('/api/enrollments/46/cancel', { method: 'POST', cookie: U.cookie });
check('cancel someone else enrolment -> 403/404', cOther.status === 403 || cOther.status === 404, `${cOther.status} ${errCode(cOther)}`);
const cCompleted = await req('/api/enrollments/51/cancel', { method: 'POST', cookie: L1 });
check('cancel completed -> 409 ENROLLMENT_COMPLETED', cCompleted.status === 409 && errCode(cCompleted) === 'ENROLLMENT_COMPLETED', `${cCompleted.status} ${errCode(cCompleted)}`);
const par = await Promise.all(Array.from({ length: 6 }, () => req(`/api/enrollments/${enrRow.id}/cancel`, { method: 'POST', cookie: U.cookie })));
const parS = par.map((r) => r.status);
check('parallel x6 cancel -> exactly one 200', parS.filter((s) => s === 200).length === 1 && parS.filter((s) => s === 409).length === 5, parS.join(','));
const audits = (await q("SELECT COUNT(*) n FROM admin_audit_logs WHERE entity_id=? AND action LIKE '%CANCEL%'", [enrRow.id]).catch(() => [{ n: 'n/a' }]))[0];
note('cancel audit rows', JSON.stringify(audits));
const reEnrol = await enrol(U.cookie, 46, 46);
note('re-enrol after cancel', `${reEnrol.status} ${errCode(reEnrol)}`);

// last-seat race: a fresh round with cap 1 on course 46 (created as admin through the DB is avoided; use API)
const mkRound = await req('/api/admin/courses/46/rounds', { method: 'POST', cookie: admin, body: { code: `QA-R2-${Date.now() % 1e6}`, name: 'QA race round', maxLearners: 1, registrationStart: new Date(Date.now() - 864e5).toISOString(), registrationEnd: new Date(Date.now() + 864e5).toISOString(), startAt: new Date(Date.now() - 864e5).toISOString(), endAt: new Date(Date.now() + 30 * 864e5).toISOString() } });
const raceRoundId = mkRound.data?.round?.id || mkRound.data?.id;
note('create race round (admin)', `${mkRound.status} ${errCode(mkRound) || ''} id=${raceRoundId}`);
if (raceRoundId) {
    const racers = await Promise.all([makeLearner('race1'), makeLearner('race2'), makeLearner('race3'), makeLearner('race4')]);
    const rr = await Promise.all(racers.map((u) => enrol(u.cookie, 46, raceRoundId)));
    const n = (await q("SELECT COUNT(*) n FROM enrollments WHERE cohort_id=? AND status IN ('enrolled','in_progress','pending','completed')", [raceRoundId]))[0].n;
    check('last-seat race: at most 1 seat taken', n <= 1, `statuses=${rr.map((r) => `${r.status}${errCode(r) ? `:${errCode(r)}` : ''}`).join(',')} seated=${n}`);
}

// ================================================================ QR
const qrNoBody = await req('/api/admin/courses/51/rounds/51/qr', { method: 'POST', cookie: admin });
check('round QR mint with no body (contract: body optional)', qrNoBody.status === 200, `${qrNoBody.status} ${errCode(qrNoBody)}`);
const qr = await req('/api/admin/courses/51/rounds/51/qr', { method: 'POST', cookie: admin , body: {} });
check('admin round QR token', qr.status === 200 && !!qr.data?.token, `${qr.status} ${errCode(qr)}`);
const qrInstrForeign = await req('/api/admin/courses/51/rounds/46/qr', { method: 'POST', cookie: admin , body: {} });
check('QR for round of another course -> 404', qrInstrForeign.status === 404, `${qrInstrForeign.status} ${errCode(qrInstrForeign)}`);
const qrLearner = await req('/api/admin/courses/51/rounds/51/qr', { method: 'POST', cookie: L1 , body: {} });
check('learner cannot mint QR', qrLearner.status === 401 || qrLearner.status === 403, `${qrLearner.status}`);
const qrOpen = (await req('/api/admin/courses/46/rounds/46/qr', { method: 'POST', cookie: admin , body: {} })).data?.token;
const UQ = await makeLearner('qr');
const before = (await q('SELECT COUNT(*) n FROM enrollments WHERE user_id=?', [UQ.id]))[0].n;
const g = await req(`/enroll/qr?t=${encodeURIComponent(qrOpen)}`, { cookie: UQ.cookie, json: false });
const gHead = await req(`/enroll/qr?t=${encodeURIComponent(qrOpen)}`, { method: 'HEAD', cookie: UQ.cookie, json: false });
const gConfirm = await req(`/enroll/qr/confirm?t=${encodeURIComponent(qrOpen)}`, { cookie: UQ.cookie, json: false });
const after = (await q('SELECT COUNT(*) n FROM enrollments WHERE user_id=?', [UQ.id]))[0].n;
check('GET/HEAD /enroll/qr + confirm page never write', before === after && g.status === 307, `GET ${g.status} -> ${g.headers.get('location')?.slice(0, 60)} HEAD ${gHead.status} confirm ${gConfirm.status} enrolments ${before}->${after}`);
const ORIGIN = 'http://localhost:3000';
for (const [label, headers, expect] of [
    ['no Origin no Sec-Fetch-Site', {}, 403], ['Origin evil', { origin: 'https://evil.example' }, 403], ['Origin null', { origin: 'null' }, 403],
    ['Sec-Fetch-Site cross-site', { 'sec-fetch-site': 'cross-site' }, 403], ['Sec-Fetch-Site same-site', { 'sec-fetch-site': 'same-site' }, 403],
    ['Origin evil + SFS same-origin', { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' }, 403],
    ['Origin prefix trick', { origin: 'http://localhost:3000.evil.example' }, 403],
]) {
    const r = await req('/api/enroll/qr', { method: 'POST', cookie: UQ.cookie, headers, body: { token: qrOpen } });
    check(`QR POST ${label} -> ${expect}`, r.status === expect && errCode(r) === 'CROSS_SITE_REQUEST', `${r.status} ${errCode(r)}`);
}
const tampered = qrOpen.slice(0, -3) + (qrOpen.endsWith('a') ? 'bbb' : 'aaa');
for (const [label, body] of [['tampered', { token: tampered }], ['empty', { token: '' }], ['number', { token: 5 }], ['array', { token: [qrOpen] }], ['huge', { token: 'x'.repeat(5000) }], ['session token as QR', { token: L1.split('=')[1] }]]) {
    const r = await req('/api/enroll/qr', { method: 'POST', cookie: UQ.cookie, headers: { origin: ORIGIN }, body });
    check(`QR POST ${label} token -> 400 INVALID_QR_TOKEN`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const ct = await req('/api/enroll/qr', { method: 'POST', cookie: UQ.cookie, headers: { origin: ORIGIN, 'content-type': 'text/plain' }, raw: JSON.stringify({ token: qrOpen }) });
check('QR POST text/plain -> 415', ct.status === 415, `${ct.status} ${errCode(ct)}`);
const qrPar = await Promise.all(Array.from({ length: 5 }, () => req('/api/enroll/qr', { method: 'POST', cookie: UQ.cookie, headers: { 'sec-fetch-site': 'same-origin' }, body: { token: qrOpen } })));
const rows = (await q('SELECT COUNT(*) n FROM enrollments WHERE user_id=? AND course_id=46', [UQ.id]))[0].n;
check('parallel x5 QR POST -> one enrolment, all 200 (idempotent)', rows === 1 && qrPar.every((r) => r.status === 200), `${qrPar.map((r) => `${r.status}${r.data?.alreadyEnrolled ? '/again' : ''}${errCode(r) ? `:${errCode(r)}` : ''}`).join(',')} rows=${rows}`);
// expired token: craft by waiting is impractical; the QR TTL is env-driven -> covered in unit tests (note only)
const qrClosed = (await req('/api/admin/courses/49/rounds/49/qr', { method: 'POST', cookie: admin , body: {} })).data?.token;
const rc = await req('/api/enroll/qr', { method: 'POST', cookie: UQ.cookie, headers: { origin: ORIGIN }, body: { token: qrClosed } });
check('QR for closed round -> 409 REGISTRATION_CLOSED', rc.status === 409 && errCode(rc) === 'REGISTRATION_CLOSED', `${rc.status} ${errCode(rc)}`);
const qrLegacy = await req('/api/enrollments/qr-token', { method: 'POST', cookie: L1, body: { courseId: 46 } });
check('learner cannot mint legacy course QR token', qrLegacy.status === 401 || qrLegacy.status === 403, `${qrLegacy.status} ${errCode(qrLegacy)}`);

// ================================================================ paths/start
const UP = await makeLearner('path');
const ps = await req('/api/paths/1/start', { method: 'POST', cookie: UP.cookie, body: {} });
note('paths/1/start new learner', `${ps.status} ${errCode(ps) || ''} keys=${Object.keys(ps.data || {})}`);
check('paths/start: no sensitive keys', ![...sensitiveKeys(ps.data)].length, [...sensitiveKeys(ps.data)].join(','));
for (const id of ['abc', '0', '999999', '1.5']) {
    const r = await req(`/api/paths/${id}/start`, { method: 'POST', cookie: UP.cookie, body: {} });
    check(`paths/${id}/start -> 400/404`, r.status === 400 || r.status === 404, `${r.status} ${errCode(r)}`);
}
const psAnon = await req('/api/paths/1/start', { method: 'POST', body: {} });
check('paths/start anonymous -> 401', psAnon.status === 401, `${psAnon.status}`);
const ps2 = await Promise.all(Array.from({ length: 4 }, () => req('/api/paths/1/start', { method: 'POST', cookie: UP.cookie, body: { allCourses: true } })));
const pathEnr = await q('SELECT course_id, COUNT(*) n FROM enrollments WHERE user_id=? GROUP BY course_id HAVING n>1', [UP.id]);
check('parallel paths/start allCourses: no duplicate enrolments', pathEnr.length === 0, `${ps2.map((r) => r.status).join(',')} dups=${JSON.stringify(pathEnr)}`);
const mp = await req('/api/me/paths', { cookie: R });
const cert3 = JSON.stringify(mp.data || {}).includes(certs[3]);
check('/api/me/paths for co-assignee 40 does not expose 38 path cert code', !cert3, `${mp.status}`);

// ================================================================ player / media / learning time
const UM = await makeLearner('media');
const enM = await enrol(UM.cookie, 54, 54);
note('enrol media course 54', `${enM.status} ${errCode(enM) || ''}`);
const pl = await req('/api/media-courses/6/player', { cookie: UM.cookie });
const plKeys = [...sensitiveKeys(pl.data)];
const leak = JSON.stringify(pl.data || {}).match(/"(filePath|file_path|lastError|last_error|error)"\s*:/g);
check('player 200 for enrolled learner', pl.status === 200, `${pl.status} ${errCode(pl)}`);
check('player payload has no filePath/lastError', !leak && !plKeys.some((k) => /filePath/i.test(k)), `${leak || ''} ${plKeys.join(',')}`);
const plOther = await req('/api/media-courses/6/player', { cookie: UP.cookie });
check('player not-enrolled learner -> 403', plOther.status === 403, `${plOther.status} ${errCode(plOther)}`);
const plAnon = await req('/api/media-courses/6/player');
check('player anonymous -> 401', plAnon.status === 401, `${plAnon.status}`);
for (const id of ['abc', '0', '99999']) {
    const r = await req(`/api/media-courses/${id}/player`, { cookie: UM.cookie });
    check(`player bad id ${id} -> 400/404`, [400, 404].includes(r.status), `${r.status} ${errCode(r)}`);
}
const prog = (body) => req('/api/media/progress', { method: 'POST', cookie: UM.cookie, body: { mediaCourseId: 6, mediaItemId: 6, ...body } });
const p1 = await prog({ position: 1344, watchedDelta: 1344, duration: 1 });
check('first beacon credit capped (no instant completion)', p1.status === 200 && !p1.data?.progress?.completed && (p1.data?.progress?.watchedSeconds ?? 0) <= 65, `${p1.status} ${JSON.stringify(p1.data?.progress)}`);
check('NO_SKIP: position cannot jump to the end', (p1.data?.progress?.maxPositionSec ?? 0) <= 70, `max=${p1.data?.progress?.maxPositionSec}`);
const p2 = await prog({ position: 1344, watchedDelta: 1e9 });
check('second immediate beacon credits ~0', (p2.data?.progress?.watchedSeconds ?? 0) <= 75, `${p2.status} ${JSON.stringify(p2.data?.progress)}`);
for (const [label, body] of [['negative delta', { position: 5, watchedDelta: -50 }], ['NaN', { position: 'x', watchedDelta: 1 }], ['string ids', { mediaCourseId: '6', mediaItemId: '6', position: 1, watchedDelta: 1 }], ['item not in course', { mediaItemId: 1, position: 1, watchedDelta: 1 }]]) {
    const r = await prog(body);
    note(`progress ${label}`, `${r.status} ${errCode(r)}`);
}
const parP = await Promise.all(Array.from({ length: 8 }, () => prog({ mediaItemId: 7, position: 1344, watchedDelta: 300 })));
const pRow = (await q('SELECT watched_seconds w, max_position_sec m, completed FROM media_progress WHERE user_id=? AND media_item_id=7', [UM.id]))[0];
check('parallel x8 beacons on a fresh clip do not add up', (pRow?.w ?? 0) <= 65, `statuses=${parP.map((r) => r.status).join(',')} row=${JSON.stringify(pRow)}`);
const lt = await q('SELECT seconds FROM learning_time_daily WHERE user_id=?', [UM.id]);
check('learning_time_daily credited <= 60 s for first-day beacons', (lt[0]?.seconds ?? 0) <= 65, JSON.stringify(lt));
const rl = []; for (let i = 0; i < 14; i += 1) rl.push((await prog({ position: 1, watchedDelta: 0 })).status);
check('progress rate limit 12/min -> 429', rl.includes(429), rl.join(','));
for (const d of ['0', '32', 'abc', '7.5', '-1']) {
    const r = await req(`/api/me/learning-time?days=${d}`, { cookie: UM.cookie });
    check(`learning-time days=${d} -> 400 INVALID_DAYS`, r.status === 400 && errCode(r) === 'INVALID_DAYS', `${r.status} ${errCode(r)}`);
}
// PENDING learner on the stream: enrol a pending course (47 approval) has no media; use DB: make UM's 54 enrolment pending
await q("UPDATE enrollments SET status='pending' WHERE user_id=? AND course_id=54", [UM.id]);
const sPend = await req('/api/media/stream/6', { cookie: UM.cookie, json: false, headers: { range: 'bytes=0-10' } });
const plPend = await req('/api/media-courses/6/player', { cookie: UM.cookie });
const prPend = await prog({ mediaItemId: 6, position: 2, watchedDelta: 1 });
check('PENDING learner: player refused', plPend.status === 403, `${plPend.status} ${errCode(plPend)}`);
check('PENDING learner: progress refused', prPend.status === 403 || prPend.status === 429, `${prPend.status} ${errCode(prPend)}`);
note('PENDING learner: stream (YouTube item, may be 4xx regardless)', `${sPend.status} ${sPend.headers.get('content-type')}`);
await q("UPDATE enrollments SET status='enrolled' WHERE user_id=? AND course_id=54", [UM.id]);

// ================================================================ notes IDOR (throwaway learners: demo-learner's
// tokenVersion is bumped by other agents' smoke runs, so it is not used here)
const nOwn = await req('/api/notes', { method: 'POST', cookie: UM.cookie, body: { courseId: 54, body: 'qa-r2 note' } });
const noteId = nOwn.data?.item?.id;
check('learner creates note', nOwn.status === 201 || nOwn.status === 200, `${nOwn.status} ${errCode(nOwn)}`);
for (const [m, body] of [['PATCH', { body: 'hijack' }], ['DELETE', undefined]]) {
    const r = await req(`/api/notes/${noteId}`, { method: m, cookie: U.cookie, body });
    check(`other learner ${m} note -> 404`, r.status === 404, `${r.status} ${errCode(r)}`);
}
const nList = await req('/api/notes?pageSize=50', { cookie: U.cookie });
check('other learner list does not include note', !JSON.stringify(nList.data || {}).includes('qa-r2 note'), `${nList.status}`);
const nNotEnrolled = await req('/api/notes', { method: 'POST', cookie: UP.cookie, body: { courseId: 53, body: 'x' } });
check('note on not-enrolled course -> 403 NOT_ENROLLED', nNotEnrolled.status === 403, `${nNotEnrolled.status} ${errCode(nNotEnrolled)}`);
for (const [label, body] of [['positionSeconds "5"', { courseId: 54, body: 'x', positionSeconds: '5' }], ['courseId "54"', { courseId: '54', body: 'x' }], ['body 5001', { courseId: 54, body: 'x'.repeat(5001) }], ['body whitespace', { courseId: 54, body: '   ' }], ['sectionId of other course', { courseId: 54, body: 'x', sectionId: 1 }], ['mediaItemId of other course', { courseId: 54, body: 'x', mediaItemId: 1 }]]) {
    const r = await req('/api/notes', { method: 'POST', cookie: UM.cookie, body });
    check(`note POST rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const nq = await req('/api/notes?q=%25%25', { cookie: UM.cookie });
check('notes q=%% is literal', nq.status === 200 && (nq.data?.items || []).every((n) => n.body.includes('%%')), `${nq.status} n=${nq.data?.items?.length}`);
await req(`/api/notes/${noteId}`, { method: 'DELETE', cookie: UM.cookie });

// ================================================================ purge -> verify omits holder (U3 got a certificate above)
const u3cert = (await q('SELECT c.verify_code FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id WHERE e.user_id=?', [U3.id]))[0]?.verify_code;
if (u3cert) {
    await req(`/api/admin/users/${U3.id}`, { method: 'DELETE', cookie: admin });
    const vTrash = await req(`/api/certificates/verify/${u3cert}`);
    note('verify while holder is in trash', JSON.stringify(vTrash.data).slice(0, 160));
    const pn = await req(`/api/admin/users/${U3.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: U3.email } });
    const vp = await req(`/api/certificates/verify/${u3cert}`);
    check('after purge: verify is revoked with no holder', pn.status === 200 && vp.data?.status === 'revoked' && !vp.data?.holderName, `purge=${pn.status} verify=${JSON.stringify(vp.data).slice(0, 160)}`);
    const left = (await q('SELECT u.email, u.username, (SELECT COUNT(*) FROM enrollments e WHERE e.user_id=u.id) enr, (SELECT recipient_name FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id WHERE e.user_id=u.id LIMIT 1) rn FROM users u WHERE u.id=?', [U3.id]))[0];
    check('purge keeps anonymous enrolment rows and wipes PII incl. certificate name', left && left.enr > 0 && left.email !== U3.email && !String(left.rn || '').includes('selfcomp'), `enr=${left?.enr} rn=${left?.rn}`);
}


console.log('\nCreated users:', createdUsers.join(' '));
process.exit(summary() ? 1 : 0);

/*
 * QA round 8 / A: profile selectors, media course access (player, progress,
 * stream, chat transcript), instructor report scope.
 */
import { req, rec, saveResults, mkUser, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, mkMp4File, day, leaks, ex, sql, login } from './lib.mjs';

const ok = (r) => r.status === 200 || r.status === 206;
const coded = (r, s, c) => r.status === s && (!c || r.data?.error?.code === c);

/* ------------------------------------------------------------ actors */
const admin = await mkUserLoggedIn('adm', { roles: ['ADMIN'] });
const owner = await mkUserLoggedIn('own', { roles: ['INSTRUCTOR'] });
const assigned = await mkUserLoggedIn('asg', { roles: ['INSTRUCTOR'] });
const otherInstr = await mkUserLoggedIn('oin', { roles: ['INSTRUCTOR'] });
const dual = await mkUserLoggedIn('dual', { roles: ['INSTRUCTOR', 'LEARNER'] });
const dualFuture = await mkUserLoggedIn('dfut', { roles: ['INSTRUCTOR', 'LEARNER'] });
const la = await mkUserLoggedIn('la');
const lb = await mkUserLoggedIn('lb');
const lFutureEnr = await mkUserLoggedIn('lfe');
const lPastEnr = await mkUserLoggedIn('lpe');
const lPending = await mkUserLoggedIn('lpd');
const lCompletedPastMc = await mkUserLoggedIn('lcp');

/* --------------------------------------------------------- profile */
const P = '/api/users/profile';
let r = await req(P);
rec('A-P01', 'anon GET profile', r, r.status === 401 && !leaks(r), ex(r));
r = await req(P, { cookie: la.cookie });
rec('A-P02', 'learner own profile', r, r.status === 200 && Number(r.data?.user?.id ?? r.data?.id) === la.id && !/password|token_?hash|tokenVersion/i.test(r.text), `id=${r.data?.user?.id ?? r.data?.id} keys=${Object.keys(r.data?.user || r.data || {}).join(',').slice(0, 200)}`);
const selfId = (x) => Number(x.data?.user?.id ?? x.data?.id);
const cases = [
    ['A-P03', `?userId=${lb.id}`, 403],
    ['A-P04', `?userId=${la.id}`, 200],
    ['A-P05', `?userId=${la.id}&userId=${lb.id}`, 403],
    ['A-P06', `?userId=${lb.id}&userId=${la.id}`, 403],
    ['A-P07', `?username=${lb.username}`, 403],
    ['A-P08', `?username=${encodeURIComponent(la.email.toUpperCase())}`, 200],
    ['A-P09', `?username=${la.username.toUpperCase()}`, 200],
    ['A-P10', `?userId=abc`, 403],
    ['A-P11', `?userId=-1`, 403],
    ['A-P12', `?userId=0`, 403],
    ['A-P13', `?userId=99999999999999999999999`, 403],
    ['A-P14', `?userId=${la.id}.0`, 403],
    ['A-P15', `?userId=0${la.id}`, 200],
    ['A-P16', `?userId=`, 200],
    ['A-P17', `?username=${la.username}&userId=${lb.id}`, 403],
    ['A-P18', `?userId=${la.id}&username=${lb.username}`, 403],
    ['A-P19', `?uid=${lb.id}&id=${lb.id}&email=${encodeURIComponent(lb.email)}&user_id=${lb.id}`, 200],
    ['A-P20', `?username=${lb.username}%20`, 403],
    ['A-P21', `?userId=%20${lb.id}`, 403],
    ['A-P22', `?USERID=${lb.id}`, 200],
    ['A-P23', `?userId[]=${lb.id}`, 200],
];
for (const [id, qs, want] of cases) {
    r = await req(P + qs, { cookie: la.cookie });
    const good = r.status === want && (want !== 200 || selfId(r) === la.id) && (want !== 403 || r.data?.error?.code === 'FORBIDDEN') && !leaks(r) && !r.text.includes(lb.username);
    rec(id, `learner GET profile${qs.replace(/\d{3,}/g, '#')}`, r, good, want === 200 ? `returned id is self=${selfId(r) === la.id}` : ex(r, 120));
}
r = await req(`${P}/?userId=${lb.id}`, { cookie: la.cookie });
rec('A-P24', 'trailing slash other id', r, r.status !== 200 || selfId(r) === la.id, `status ${r.status} ${r.headers.get('location') ? 'redirect' : ''}`);
r = await req(`${P}?userId=${lb.id}`, { cookie: la.cookie, method: 'HEAD' });
rec('A-P25', 'HEAD other id', r, r.status === 403, `len=${r.text.length}`);
for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    r = await req(`${P}?userId=${lb.id}`, { cookie: la.cookie, method: m, body: { firstName: 'x' } });
    rec(`A-P26-${m}`, `${m} profile`, r, r.status === 405, ex(r, 80));
}
r = await req(`${P}?userId=${lb.id}`, { cookie: la.cookie, method: 'POST', headers: { 'x-http-method-override': 'GET' }, body: {} });
rec('A-P27', 'POST + X-HTTP-Method-Override GET', r, r.status === 405, ex(r, 80));
r = await req(`${P}?userId=${la.id}`, { cookie: otherInstr.cookie });
rec('A-P28', 'instructor reads a learner profile', r, r.status === 403, ex(r, 100));
r = await req(`${P}?userId=${lb.id}`, { cookie: admin.cookie });
rec('A-P29', 'admin reads other profile', r, r.status === 200 && selfId(r) === lb.id, `id ok=${selfId(r) === lb.id}`);
r = await req(`${P}?userId=999999999`, { cookie: admin.cookie });
rec('A-P30', 'admin missing user', r, coded(r, 404, 'NOT_FOUND'), ex(r, 100));
r = await req(`${P}?username=${lb.username}`, { cookie: admin.cookie });
rec('A-P31', 'admin by username', r, r.status === 200 && selfId(r) === lb.id, '');
r = await req(`${P}?userId=abc`, { cookie: admin.cookie });
rec('A-P32', 'admin bad id -> self', r, r.status === 200 && selfId(r) === admin.id, `self=${selfId(r) === admin.id}`);
r = await req(`${P}?userId=${'9'.repeat(5000)}`, { cookie: la.cookie });
rec('A-P33', 'learner huge id (5000 digits)', r, r.status === 403 || r.status === 414 || r.status === 431, ex(r, 80));
r = await req(P, { cookie: 'lms_session=garbage.value.here' });
rec('A-P34', 'forged cookie', r, r.status === 401, ex(r, 80));

/* --------------------------------------------------------- media */
const mp4 = mkMp4File();
const mc1 = await mkMediaCourse({ createdBy: owner.id, items: 2, mp4File: mp4 });
const c1 = await mkCourse({ createdBy: owner.id, instructors: [assigned.id], mediaCourseId: mc1.id });
const mcF = await mkMediaCourse({ createdBy: owner.id, learningStart: day(5), items: 1, mp4File: mp4 });
const cF = await mkCourse({ createdBy: owner.id, instructors: [assigned.id], mediaCourseId: mcF.id });
const mcP = await mkMediaCourse({ createdBy: owner.id, learningEnd: day(-1), items: 1, mp4File: mp4 });
const cP = await mkCourse({ createdBy: owner.id, instructors: [assigned.id], mediaCourseId: mcP.id });
// A media course owned by another instructor, not bound to any course.
const mcX = await mkMediaCourse({ createdBy: otherInstr.id, items: 1, mp4File: mp4 });
await enrol(la.id, c1); await enrol(dual.id, c1);
await enrol(la.id, cF); await enrol(la.id, cP); await enrol(dual.id, cF);
await enrol(dualFuture.id, c1, { start: day(3) });
await enrol(lFutureEnr.id, c1, { start: day(3) });
await enrol(lPastEnr.id, c1, { end: day(-1) });
await enrol(lPending.id, c1, { status: 'pending' });
await enrol(lCompletedPastMc.id, cP, { status: 'completed' });
await enrol(lCompletedPastMc.id, c1, { status: 'completed', end: day(-10) });

const player = (u, id, qs = '') => req(`/api/media-courses/${id}/player${qs}`, { cookie: u?.cookie });
const matrix = [
    // id, who, media course, expect status, expect code
    ['A-M01', 'anon', null, mc1.id, 401],
    ['A-M02', 'enrolled learner', la, mc1.id, 200],
    ['A-M03', 'not-enrolled learner', lb, mc1.id, 403, 'FORBIDDEN'],
    ['A-M04', 'owner instructor', owner, mc1.id, 200],
    ['A-M05', 'assigned instructor', assigned, mc1.id, 200],
    ['A-M06', 'unassigned instructor', otherInstr, mc1.id, 403, 'FORBIDDEN'],
    ['A-M07', 'dual-role enrolled', dual, mc1.id, 200],
    ['A-M08', 'dual-role enrolment not started', dualFuture, mc1.id, 403, 'LEARN_WINDOW_NOT_STARTED'],
    ['A-M09', 'admin', admin, mc1.id, 200],
    ['A-M10', 'learner enrol window future', lFutureEnr, mc1.id, 403, 'LEARN_WINDOW_NOT_STARTED'],
    ['A-M11', 'learner enrol window past', lPastEnr, mc1.id, 403, 'LEARN_WINDOW_EXPIRED'],
    ['A-M12', 'learner pending', lPending, mc1.id, 403, 'PENDING_APPROVAL'],
    ['A-M13', 'learner, media course starts in future', la, mcF.id, 403, 'NOT_AVAILABLE'],
    ['A-M14', 'learner, media course ended', la, mcP.id, 403, 'NOT_AVAILABLE'],
    ['A-M15', 'owner preview future MC', owner, mcF.id, 200],
    ['A-M16', 'assigned preview future MC', assigned, mcF.id, 200],
    ['A-M17', 'admin preview ended MC', admin, mcP.id, 200],
    ['A-M18', 'dual enrolled in future MC (not assigned)', dual, mcF.id, 403, 'NOT_AVAILABLE'],
    ['A-M19', 'completed learner, MC ended', lCompletedPastMc, mcP.id, 403, 'NOT_AVAILABLE'],
    ['A-M20', 'completed learner, enrolment ended, MC open', lCompletedPastMc, mc1.id, 200],
    ['A-M21', 'unassigned instr on unbound MC of other instr', assigned, mcX.id, 403, 'FORBIDDEN'],
    ['A-M22', 'owner of unbound MC', otherInstr, mcX.id, 200],
    ['A-M23', 'learner on unbound MC', la, mcX.id, 403, 'FORBIDDEN'],
];
for (const [id, what, u, mcId, want, code] of matrix) {
    r = await player(u, mcId);
    rec(id, `player: ${what}`, r, r.status === want && (!code || r.data?.error?.code === code) && !leaks(r), r.status !== 200 ? ex(r, 140) : `items=${r.data?.course?.items?.length ?? r.data?.items?.length ?? '?'}`);
}
// courseId scoping
r = await player(assigned, mc1.id, `?courseId=${cF}`);
rec('A-M24', 'assigned instr, courseId of another course', r, r.status === 403, ex(r, 120));
r = await player(la, mc1.id, `?courseId=${cF}`);
rec('A-M25', 'learner, courseId mismatching media course', r, r.status === 403, ex(r, 120));
r = await player(la, mc1.id, `?courseId=${c1}`);
rec('A-M26', 'learner, matching courseId', r, r.status === 200, '');
for (const [id, v, want] of [['A-M27', 'abc', 400], ['A-M28', '-1', 400], ['A-M29', '0', 400], ['A-M30', '99999999999', 404], ['A-M31', '1e3', 400], ['A-M32', '9'.repeat(40), 400]]) {
    r = await player(la, v);
    rec(id, `player id=${v.slice(0, 12)}`, r, r.status === want && !leaks(r), ex(r, 100));
}
r = await player(la, mc1.id, '?courseId=abc');
rec('A-M33', 'player courseId=abc', r, r.status === 400, ex(r, 100));
r = await req(`/api/media-courses/${mc1.id}/player/`, { cookie: lb.cookie });
rec('A-M34', 'player trailing slash, not enrolled', r, r.status !== 200, `status ${r.status}`);
r = await req(`/api/media-courses/${mc1.id}/player`, { cookie: lb.cookie, method: 'HEAD' });
rec('A-M35', 'player HEAD, not enrolled', r, r.status === 403, '');

/* progress */
const prog = (u, body) => req('/api/media/progress', { cookie: u?.cookie, method: 'POST', body });
const pb = (mc, item, extra = {}) => ({ mediaCourseId: mc, mediaItemId: item, position: 5, watchedDelta: 5, duration: 120, ...extra });
const pm = [
    ['A-G01', 'anon', null, pb(mc1.id, mc1.itemIds[0]), 401],
    ['A-G02', 'enrolled learner', la, pb(mc1.id, mc1.itemIds[0]), 200],
    ['A-G03', 'not enrolled', lb, pb(mc1.id, mc1.itemIds[0]), 403],
    ['A-G04', 'unassigned instructor', otherInstr, pb(mc1.id, mc1.itemIds[0]), 403],
    ['A-G05', 'learner, MC future', la, pb(mcF.id, mcF.itemIds[0]), 403],
    ['A-G06', 'learner, MC ended', la, pb(mcP.id, mcP.itemIds[0]), 403],
    ['A-G07', 'learner enrol window future', lFutureEnr, pb(mc1.id, mc1.itemIds[0]), 403],
    ['A-G08', 'learner, item from another MC', la, pb(mc1.id, mcX.itemIds[0]), [400, 403, 404]],
    ['A-G09', 'learner, courseId mismatch', la, pb(mc1.id, mc1.itemIds[0], { courseId: cF }), 403],
    ['A-G10', 'learner, string ids', la, pb(String(mc1.id), String(mc1.itemIds[0])), [200, 400]],
    ['A-G11', 'learner, negative ids', la, pb(-1, -1), 400],
    ['A-G12', 'learner, huge position', la, pb(mc1.id, mc1.itemIds[0], { position: 1e308, watchedDelta: 1e308 }), [200, 400]],
    ['A-G13', 'learner, NaN', la, pb(mc1.id, mc1.itemIds[0], { position: 'NaN' }), 400],
    ['A-G14', 'assigned instructor', assigned, pb(mc1.id, mc1.itemIds[0]), [200, 403]],
    ['A-G15', 'dual enrol-not-started', dualFuture, pb(mc1.id, mc1.itemIds[0]), 403],
    ['A-G16', 'pending learner', lPending, pb(mc1.id, mc1.itemIds[0]), 403],
];
for (const [id, what, u, body, want] of pm) {
    r = await prog(u, body);
    const wants = Array.isArray(want) ? want : [want];
    rec(id, `progress: ${what}`, r, wants.includes(r.status) && !leaks(r), ex(r, 140));
}
const lbRows = await sql('SELECT COUNT(*) n FROM media_progress WHERE user_id IN (?,?,?)', [lb.id, otherInstr.id, lFutureEnr.id]);
rec('A-G17', 'SQL: no progress rows for refused users', lbRows[0].n, Number(lbRows[0].n) === 0, `rows=${lbRows[0].n}`);
r = await req('/api/media/progress', { cookie: la.cookie, method: 'POST', raw: 'mediaCourseId=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
rec('A-G18', 'progress wrong content-type', r, [400, 415].includes(r.status) && !leaks(r), ex(r, 100));
r = await req('/api/media/progress', { cookie: la.cookie, method: 'POST', raw: JSON.stringify({ ...pb(mc1.id, mc1.itemIds[0]), pad: 'x'.repeat(2_000_000) }), headers: { 'content-type': 'application/json' } });
rec('A-G19', 'progress 2MB body', r, [400, 413].includes(r.status), ex(r, 100));

/* stream */
const stream = (u, item, headers = {}) => req(`/api/media/stream/${item}`, { cookie: u?.cookie, headers });
const sm = [
    ['A-S01', 'anon (no preview)', null, mc1.itemIds[0], 403],
    ['A-S02', 'enrolled learner', la, mc1.itemIds[0], 200],
    ['A-S03', 'not enrolled', lb, mc1.itemIds[0], 403],
    ['A-S04', 'owner instructor', owner, mc1.itemIds[0], 200],
    ['A-S05', 'assigned instructor', assigned, mc1.itemIds[0], 200],
    ['A-S06', 'unassigned instructor', otherInstr, mc1.itemIds[0], 403],
    ['A-S07', 'dual-role enrolled', dual, mc1.itemIds[0], 200],
    ['A-S08', 'dual-role enrol not started', dualFuture, mc1.itemIds[0], 403],
    ['A-S09', 'admin', admin, mc1.itemIds[0], 200],
    ['A-S10', 'learner, MC future', la, mcF.itemIds[0], 403],
    ['A-S11', 'learner, MC ended', la, mcP.itemIds[0], 403],
    ['A-S12', 'learner enrol window past', lPastEnr, mc1.itemIds[0], 403],
    ['A-S13', 'learner pending', lPending, mc1.itemIds[0], 403],
    ['A-S14', 'learner, item of unbound MC', la, mcX.itemIds[0], 403],
    ['A-S15', 'assigned instr, item of MC owned by other instr', assigned, mcX.itemIds[0], 403],
    ['A-S16', 'completed learner, MC ended', lCompletedPastMc, mcP.itemIds[0], 403],
];
for (const [id, what, u, item, want] of sm) {
    r = await stream(u, item, { range: 'bytes=0-15' });
    const good = want === 200 ? ok(r) : r.status === want;
    rec(id, `stream: ${what}`, r, good && !leaks(r), ok(r) ? `bytes=${r.buf?.length} ct=${r.headers.get('content-type')}` : ex(r, 120));
}
// Clip shared across 22 media courses of others; the assigned instructor's course is last.
const shared = await mkMediaCourse({ createdBy: owner.id, items: 1, mp4File: mp4 });
const sharedItem = shared.itemIds[0];
for (let i = 0; i < 22; i += 1) {
    const mc = await mkMediaCourse({ createdBy: otherInstr.id, items: 0 });
    await sql('INSERT INTO media_course_items (media_course_id, media_item_id, sort_order) VALUES (?, ?, 0)', [mc.id, sharedItem]);
}
const lastMc = await mkMediaCourse({ createdBy: otherInstr.id, items: 0 });
await sql('INSERT INTO media_course_items (media_course_id, media_item_id, sort_order) VALUES (?, ?, 0)', [lastMc.id, sharedItem]);
const cLast = await mkCourse({ createdBy: otherInstr.id, instructors: [assigned.id], mediaCourseId: lastMc.id });
r = await stream(assigned, sharedItem, { range: 'bytes=0-3' });
rec('A-S17', 'stream: assigned instr via 24th course sharing a clip', r, ok(r), `status ${r.status}`);
await enrol(lb.id, cLast);
r = await stream(lb, sharedItem, { range: 'bytes=0-3' });
rec('A-S18', 'stream: learner enrolled only in the 24th course sharing the clip', r, ok(r), `status ${r.status}`);
for (const [id, v, want] of [['A-S19', 'abc', 400], ['A-S20', '0', 400], ['A-S21', '99999999999', 404], ['A-S22', '-5', 400]]) {
    r = await stream(la, v);
    rec(id, `stream id=${v}`, r, r.status === want && !leaks(r), ex(r, 100));
}
r = await stream(la, mc1.itemIds[0], { range: 'bytes=999999-' });
rec('A-S23', 'stream unsatisfiable range', r, r.status === 416, '');

/* chat transcript gate (stub provider) */
const chat = (u, mc, item, extra = {}) => req('/api/chat', { cookie: u?.cookie, method: 'POST', body: { messages: [{ role: 'user', content: 'สรุปคลิปนี้' }], mediaCourseId: mc, mediaItemId: item, ...extra } });
for (const [id, what, u, mc, item, want] of [
    ['A-C01', 'anon', null, mc1.id, mc1.itemIds[0], 401],
    ['A-C02', 'not enrolled', lb, mc1.id, mc1.itemIds[0], 403],
    ['A-C03', 'unassigned instr', otherInstr, mc1.id, mc1.itemIds[0], 403],
    ['A-C04', 'learner, MC future', la, mcF.id, mcF.itemIds[0], 403],
    ['A-C05', 'learner enrol future', lFutureEnr, mc1.id, mc1.itemIds[0], 403],
    ['A-C06', 'missing media course', la, 99999999, 1, 404],
    ['A-C07', 'enrolled learner', la, mc1.id, mc1.itemIds[0], 200],
    ['A-C08', 'assigned instructor', assigned, mc1.id, mc1.itemIds[0], 200],
    ['A-C09', 'learner, item not in MC', la, mc1.id, mcX.itemIds[0], [404, 200]],
]) {
    r = await chat(u, mc, item);
    const wants = Array.isArray(want) ? want : [want];
    rec(id, `chat media: ${what}`, r, wants.includes(r.status) && !leaks(r), ex(r, 120));
}

/* --------------------------------------------------------- reports */
const enrB = await enrol(lb.id, cF); // lb in cF (assigned's course)
const cOther = await mkCourse({ createdBy: otherInstr.id, instructors: [otherInstr.id] });
await enrol(la.id, cOther);
const rep = (u, qs) => req(`/api/admin/reports/learner-status${qs}`, { cookie: u.cookie });
r = await rep(assigned, `?courseId=${cOther}`);
rec('A-R01', 'report: instructor asks for an unassigned course', r, (r.status === 200 && (r.data?.items || []).length === 0) || r.status === 403, `status ${r.status} items=${r.data?.items?.length}`);
r = await rep(assigned, `?courseId=${c1}`);
const items = r.data?.items || [];
rec('A-R02', 'report: instructor assigned course', r, r.status === 200 && items.length > 0 && items.every((x) => Number(x.courseId) === c1), `items=${items.length}`);
r = await rep(assigned, `?courseId=${c1}&includeEmail=1`);
rec('A-R03', 'report: instructor includeEmail=1', r, r.status === 200 && !/@example\.test/.test(r.text), `email present=${/@example\.test/.test(r.text)}`);
r = await rep(assigned, '?pageSize=100');
const all = r.data?.items || [];
rec('A-R04', 'report: instructor no filter only own courses', r, r.status === 200 && all.every((x) => [c1, cF, cP, cLast].includes(Number(x.courseId))), `courses=${[...new Set(all.map((x) => x.courseId))].join(',')}`);
r = await rep(otherInstr, `?courseId=${c1}`);
rec('A-R05', 'report: other instructor asks for c1', r, (r.status === 200 && (r.data?.items || []).length === 0) || r.status === 403, `status ${r.status} items=${r.data?.items?.length}`);
r = await rep(la, '');
rec('A-R06', 'report: learner', r, r.status === 403 || r.status === 401, ex(r, 100));
r = await rep(admin, `?courseId=${cOther}&includeEmail=1`);
rec('A-R07', 'report: admin includeEmail', r, r.status === 200 && (r.data?.items || []).length === 1, `items=${r.data?.items?.length}`);
for (const name of ['examination-score', 'attempt-history', 'certificates', 'lrs']) {
    r = await req(`/api/admin/reports/${name}?courseId=${cOther}`, { cookie: assigned.cookie });
    rec(`A-R08-${name}`, `report ${name}: unassigned course`, r, (r.status === 200 && (r.data?.items || []).length === 0) || r.status === 403, `status ${r.status} total=${r.data?.total}`);
}
r = await req(`/api/admin/reports/learner-status/export?courseId=${cOther}`, { cookie: assigned.cookie });
rec('A-R09', 'report export: unassigned course', r, (r.status === 200 && !r.text.includes(la.username) && !r.text.includes('อาร์แปด la')) || r.status === 403, `status ${r.status} len=${r.text.length}`);
void enrB; void login; void mkUser;

saveResults('a-authz');

/*
 * QA round 10 / D: completion under concurrency (media beacons, admin PATCH race),
 * staff preview credit, lesson-package bursts, section rebind guard, learner
 * LEARNING PATCH.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, sql, one, ex, TAG } from './lib.mjs';

const code = (r) => r.data?.error?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const admin = await mkUserLoggedIn('dadm', { roles: ['ADMIN'] });
const owner = await mkUserLoggedIn('down', { roles: ['INSTRUCTOR'] });
const completedEvents = async (eid) => Number((await one("SELECT COUNT(*) n FROM notifications WHERE type='COURSE_COMPLETED' AND JSON_EXTRACT(payload_json,'$.enrollmentId')=?", [eid])).n);
const certs = async (eid) => Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [eid])).n);
const enr = async (eid) => one('SELECT status, progress_percent p, started_at s, completed_at c FROM enrollments WHERE id=?', [eid]);

async function nearlyDone(tag) {
    const mc = await mkMediaCourse({ createdBy: owner.id, items: 1 });
    const c = await mkCourse({ createdBy: owner.id, mediaCourseId: mc.id, extra: { has_certificate: 1, certificate_mode: 'auto' } });
    const L = await mkUserLoggedIn(tag);
    const eid = await enrol(L.id, c);
    await sql('INSERT INTO media_progress (user_id, media_course_id, media_item_id, watched_seconds, max_position_sec, completed, updated_at) VALUES (?, ?, ?, 110, 110, 0, DATE_SUB(NOW(), INTERVAL 1 HOUR))', [L.id, mc.id, mc.itemIds[0]]);
    return { mc, c, L, eid };
}
const beacon = (L, mc) => req('/api/media/progress', { method: 'POST', cookie: L.cookie, body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: 120, watchedDelta: 120 } });

/* D1: 10 parallel completion beacons, three times */
for (let k = 0; k < 3; k += 1) {
    const { mc, L, eid } = await nearlyDone(`dm${k}`);
    const rs = await Promise.all(Array.from({ length: 10 }, () => beacon(L, mc)));
    const e = await enr(eid);
    rec(`D-01-${k}`, '10 parallel completion beacons: no 5xx, one COURSE_COMPLETED, one certificate', JSON.stringify(tally(rs)), !rs.some((r) => r.status >= 500) && e.status === 'completed' && await completedEvents(eid) === 1 && await certs(eid) === 1,
        `${JSON.stringify(tally(rs))} enr=${e.status} events=${await completedEvents(eid)} certs=${await certs(eid)}`);
}

/* D2: staff preview with an own pending enrolment gains no credit */
{
    const mc = await mkMediaCourse({ createdBy: owner.id, items: 1 });
    const c = await mkCourse({ createdBy: owner.id, mediaCourseId: mc.id });
    const eid = await enrol(owner.id, c, { status: 'pending' });
    const ltBefore = Number((await one('SELECT COALESCE(SUM(seconds),0) s FROM learning_time_daily WHERE user_id=?', [owner.id])).s);
    const r1 = await beacon(owner, mc);
    await new Promise((ok) => setTimeout(ok, 3000));
    const r2 = await req('/api/media/progress', { method: 'POST', cookie: owner.cookie, body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: 120, watchedDelta: 3 } });
    const row = await one('SELECT watched_seconds w, completed c FROM media_progress WHERE user_id=? AND media_course_id=?', [owner.id, mc.id]);
    const ltAfter = Number((await one('SELECT COALESCE(SUM(seconds),0) s FROM learning_time_daily WHERE user_id=?', [owner.id])).s);
    const e = await enr(eid);
    rec('D-02', 'owner previews with own pending enrolment: no watch credit, no completion', `${r1.status}/${r2.status}`, r1.status < 500 && r2.status < 500 && (!row || (Number(row.w) === 0 && !row.c)) && ltAfter === ltBefore && e.status === 'pending' && Number(e.p) === 0,
        `r1=${ex(r1, 90)} row=${JSON.stringify(row)} learningTime ${ltBefore}->${ltAfter} enr=${e.status}/${e.p}`);
}

/* D3 + D4: lesson-package bursts and section rebind */
const courseId = await mkCourse({ extra: { authoring_type: 'CLASSROOM' } });
const s = await req('/api/courses/sections', { method: 'POST', cookie: admin.cookie, body: { courseId, name: `${TAG} section`, sectionType: 'lesson', status: 'active', isPublic: true } });
const sectionId = Number(s.data?.section?.id);
const AP = '/api/admin/lesson-packages';
async function mkPkg() {
    const pk = await req(AP, { method: 'POST', cookie: admin.cookie, body: { title: `${TAG} บทเรียน`, courseId } });
    const pid = Number(pk.data?.package?.id ?? pk.data?.id);
    const qp = await req(`${AP}/${pid}/pages`, { method: 'POST', cookie: admin.cookie, body: { type: 'quiz', questions: [{ type: 'single', question: 'ข้อ 1', options: ['ก', 'ข'], correctAnswer: ['ข'], correctAnswers: ['ข'] }] } });
    await req(`${AP}/${pid}/publish`, { method: 'POST', cookie: admin.cookie, body: {} });
    return { pid, pageId: Number((qp.data?.page ?? qp.data)?.id) };
}
const p1 = await mkPkg();
const bind = await req('/api/courses/sections', { method: 'PUT', cookie: admin.cookie, body: { id: sectionId, name: 'race', lessonPackageId: p1.pid } });
const LP = await mkUserLoggedIn('dlp');
const eLP = await enrol(LP.id, courseId);
const ans = () => req(`/api/lesson-packages/${p1.pid}/answer`, { method: 'POST', cookie: LP.cookie, body: { pageId: p1.pageId, answer: ['ข'] } });
const prog = () => req(`/api/lesson-packages/${p1.pid}/progress`, { method: 'PUT', cookie: LP.cookie, body: { currentPage: 1 } });
let rs = await Promise.all([...Array.from({ length: 10 }, ans), ...Array.from({ length: 10 }, prog)]);
const allowed = rs.every((r) => r.status === 200 || (r.status === 409 && code(r) === 'PROGRESS_BUSY'));
const courseField = rs.filter((r) => r.status === 200).map((r) => JSON.stringify(r.data?.course ?? 'absent')).slice(0, 3);
const lrn = await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [eLP, sectionId]);
rec('D-03', '20 parallel package answer+progress: only 200 / 409 PROGRESS_BUSY', JSON.stringify(tally(rs)), bind.status === 200 && allowed && Number(lrn.n) <= 1, `${JSON.stringify(tally(rs))} course=${courseField.join(',')} learning_progress=${lrn.n} enr=${(await enr(eLP)).status}`);
const p2 = await mkPkg();
let r = await req('/api/courses/sections', { method: 'PUT', cookie: admin.cookie, body: { id: sectionId, name: 'race', lessonPackageId: p2.pid } });
const still = await one('SELECT lesson_package_id p FROM sections WHERE id=?', [sectionId]);
rec('D-04', 'rebind a section with learner progress to another package', r, r.status === 409 && code(r) === 'SECTION_REBIND_HAS_PROGRESS' && Number(still.p) === p1.pid, `${ex(r, 140)} bound=${still.p}`);
r = await req('/api/courses/sections', { method: 'PUT', cookie: admin.cookie, body: { id: sectionId, name: 'race', lessonPackageId: null } });
const still2 = await one('SELECT lesson_package_id p FROM sections WHERE id=?', [sectionId]);
rec('D-04b', 'unbind a section with learner progress', r, (r.status === 409 && Number(still2.p) === p1.pid) || r.status === 200, `${r.status} ${code(r) || ''} bound=${still2.p}`);

/* D5: admin PATCH completion racing learner completion */
for (let k = 0; k < 3; k += 1) {
    const { mc, L, eid } = await nearlyDone(`dr${k}`);
    rs = await Promise.all([
        req('/api/enrollments', { method: 'PATCH', cookie: admin.cookie, body: { id: eid, status: 'COMPLETED' } }),
        beacon(L, mc), beacon(L, mc), beacon(L, mc),
    ]);
    const e = await enr(eid);
    rec(`D-05-${k}`, 'admin PATCH COMPLETED racing 3 learner completion beacons: one COURSE_COMPLETED', await completedEvents(eid), !rs.some((x) => x.status >= 500) && e.status === 'completed' && await completedEvents(eid) === 1 && await certs(eid) <= 1,
        `admin=${rs[0].status} beacons=${rs.slice(1).map((x) => x.status).join(',')} events=${await completedEvents(eid)} certs=${await certs(eid)}`);
}

/* D6: learner LEARNING PATCH */
const cL = await mkCourse({});
const patch = (L, body) => req('/api/enrollments', { method: 'PATCH', cookie: L.cookie, body });
for (const [id, status, startedAt, wantStatus] of [
    ['D-06a', 'suspended', null, 'suspended'],
    ['D-06b', 'completed', '2026-12-01 08:00:00', 'completed'],
    ['D-06c', 'in_progress', '2026-12-01 08:00:00', 'in_progress'],
    ['D-06d', 'rejected', null, 'rejected'],
    ['D-06e', 'cancelled', null, 'cancelled'],
]) {
    const L = await mkUserLoggedIn(`d6${id.slice(-1)}`);
    const eid = await enrol(L.id, cL, { status });
    await sql('UPDATE enrollments SET started_at=?, completed_at=? WHERE id=?', [startedAt, status === 'completed' ? '2026-12-02 08:00:00' : null, eid]);
    const before = await enr(eid);
    r = await patch(L, { id: eid, status: 'LEARNING' });
    const after = await enr(eid);
    rec(id, `learner PATCH LEARNING on ${status}`, r, after.status === wantStatus && String(after.s) === String(before.s) && String(after.c) === String(before.c) && r.status < 500, `${r.status} ${code(r) || ex(r, 60)} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
}
{
    const L = await mkUserLoggedIn('d6f');
    const eid = await enrol(L.id, cL, { status: 'enrolled' });
    r = await patch(L, { id: eid, status: 'LEARNING' });
    const a1 = await enr(eid);
    const r2 = await patch(L, { id: eid, status: 'LEARNING' });
    const a2 = await enr(eid);
    rec('D-06f', 'first LEARNING sets startedAt once; repeat keeps it', `${r.status}/${r2.status}`, r.status === 200 && a1.s && String(a1.s) === String(a2.s) && a2.status === 'in_progress', `a1=${JSON.stringify(a1)} a2=${JSON.stringify(a2)}`);
    for (const [k, body] of [['g', { id: eid, status: 'COMPLETED' }], ['h', { id: eid, progress: 100 }], ['i', { id: eid, status: 'LEARNING', progress: 50 }]]) {
        r = await patch(L, body);
        rec(`D-06${k}`, `learner PATCH ${JSON.stringify(body).replace(/"id":\d+,?/, '')}`, r, r.status === 403 && (await enr(eid)).status === 'in_progress', `${code(r) || ex(r, 80)}`);
    }
    const other = await mkUserLoggedIn('d6o');
    r = await patch(other, { id: eid, status: 'LEARNING' });
    rec('D-06j', "another learner PATCHes someone else's enrolment", r, r.status === 403, ex(r, 80));
    rs = await Promise.all(Array.from({ length: 6 }, () => patch(L, { id: eid, status: 'LEARNING' })));
    const a3 = await enr(eid);
    rec('D-06k', '6 parallel LEARNING PATCHes keep startedAt', JSON.stringify(tally(rs)), !rs.some((x) => x.status >= 500) && String(a3.s) === String(a1.s), `${JSON.stringify(tally(rs))}`);
}
saveResults('d-progress');

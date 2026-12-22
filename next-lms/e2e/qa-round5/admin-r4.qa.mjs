/*
 * QA round 5 (copy of the round-4 script, run with QA_TAG=r5): N2 (foreign exam sets through every caller), N3 (instructor category writes), N8 (QR mint
 * body handling), N9 (report pageSize), N13 (template list for instructors), N14 (reason control chars),
 * media course items ownership, round/course delete with enrolments, N6 beacon compression.
 * Technique refs: OWASP WSTG-ATHZ-02/-03 (authorization bypass, privilege escalation), WSTG-ATHZ-04 (IDOR),
 * WSTG-BUSL-04 (process timing) — https://owasp.org/www-project-web-security-testing-guide/
 * Run from next-lms/:  QA_TAG=r5 node e2e/qa-round5/admin-r4.qa.mjs
 * Creates QA-R5 courses (admin- and instructor-owned), quizzes, rounds, media items/courses, a category,
 * qa-r5-* users. Seeded data is read only.
 */
import { check, note, summary, req, session, errCode, uniq, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, enrol } from '../qa-round2/fixtures.mjs';
import { makeCourse, makeRound, addSection } from '../qa-round4/course-fixture.mjs';
import { makeR4Learner, makeR4Instructor } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const I = await makeR4Instructor('n2i');
const cat = (await q("SELECT id FROM categories WHERE code='DEMO-OFFICE'"))[0].id;
const d = (days) => new Date(Date.now() + days * 864e5).toISOString();

// ---------------------------------------------------------------- N2 foreign exam sets
const { id: adminCourse } = await makeCourse('n2a');
const fq = await req('/api/admin/question-bank/quizzes', { method: 'POST', cookie: admin, body: { courseId: adminCourse, title: 'QA-R5 foreign quiz', passingScore: 50, status: 'published', rules: [{ bankId: 1, count: 1 }] } });
const foreignQuiz = fq.data?.quiz?.id;
const own = await req('/api/admin/courses', { method: 'POST', cookie: I.cookie, body: { courseCode: `QA-R5-I-${uniq()}`, title: 'QA-R5 instructor course', titleEn: 'QA R4 instr', categoryId: cat, type: 'CLASSROOM', description: '<p>x</p>', instructorIds: [I.id], status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none' } });
const ownCourse = own.data?.course?.id ?? own.data?.id;
note('setup N2', `foreignQuiz=${foreignQuiz} (${fq.status}) instructorCourse=${ownCourse} (${own.status} ${errCode(own) || ''} ${own.data?.error?.field || ''})`);
const exam = { examSetId: foreignQuiz, attempts: 1, passMark: 50, timeLimitMin: 10 };
const tries = [
    ['course create preTest', () => req('/api/admin/courses', { method: 'POST', cookie: I.cookie, body: { courseCode: `QA-R5-J-${uniq()}`, title: 'QA-R5 j', titleEn: 'QA R4 j', categoryId: cat, type: 'CLASSROOM', description: '<p>x</p>', instructorIds: [I.id], status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none', preTest: exam } })],
    ['course draft postTest', () => req('/api/admin/courses/draft', { method: 'POST', cookie: I.cookie, body: { courseCode: `QA-R5-K-${uniq()}`, title: 'QA-R5 k', titleEn: 'QA R4 k', categoryId: cat, type: 'CLASSROOM', postTest: exam } })],
    ['course PATCH preTest', () => req(`/api/admin/courses/${ownCourse}`, { method: 'PATCH', cookie: I.cookie, body: { preTest: exam } })],
    ['course PATCH saveDraft postTest', () => req(`/api/admin/courses/${ownCourse}`, { method: 'PATCH', cookie: I.cookie, body: { saveDraft: true, postTest: exam } })],
    ['round create exam', () => req(`/api/admin/courses/${ownCourse}/rounds`, { method: 'POST', cookie: I.cookie, body: { code: `QA-R5-${uniq()}`, name: 'r', detail: '<p>x</p>', registrationStart: d(-1), registrationEnd: d(5), learningStart: d(-1), learningEnd: d(30), status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none', exam } })],
];
for (const [label, fn] of tries) {
    const r = await fn();
    check(`N2 instructor ${label} with a foreign quiz -> refused`, r.status === 400 || r.status === 403 || r.status === 404, `${r.status} ${errCode(r) || ''} ${r.data?.error?.field || ''}`);
}
const okRound = await req(`/api/admin/courses/${ownCourse}/rounds`, { method: 'POST', cookie: I.cookie, body: { code: `QA-R5-${uniq()}`, name: 'r', detail: '<p>x</p>', registrationStart: d(-1), registrationEnd: d(5), learningStart: d(-1), learningEnd: d(30), status: 'active', visibility: 'hidden', approval: 'auto', certificate: 'none' } });
const rid = okRound.data?.round?.id ?? okRound.data?.id;
if (rid) {
    const up = await req(`/api/admin/courses/${ownCourse}/rounds/${rid}`, { method: 'PATCH', cookie: I.cookie, body: { exam } });
    check('N2 instructor round PATCH exam with a foreign quiz -> refused', up.status >= 400, `${up.status} ${errCode(up) || ''}`);
}
const es = await req('/api/admin/question-bank/exam-sets', { cookie: I.cookie });
check('N2 exam-set list for the instructor has no foreign quiz', es.status === 200 && !(es.data?.items || []).some((x) => x.id === foreignQuiz), `ids=${(es.data?.items || []).map((x) => x.id)}`);
const adminBind = await req(`/api/admin/courses/${adminCourse}`, { method: 'PATCH', cookie: admin, body: { preTest: { ...exam, examSetId: 999999 } } });
check('N2 admin: nonexistent quiz id refused', adminBind.status === 400, `${adminBind.status} ${errCode(adminBind)}`);

// ---------------------------------------------------------------- N3 categories
const ac = await req('/api/categories', { method: 'POST', cookie: admin, body: { name: `หมวด QA R4 ${uniq()}` } });
const acId = ac.data?.category?.id ?? ac.data?.id;
for (const [label, method, path, body] of [['POST', 'POST', '/api/categories', { name: 'instructor cat' }], ['PUT isActive', 'PUT', `/api/categories?id=${acId}`, { isActive: false }],
    ['PUT rename', 'PUT', `/api/categories?id=${acId}`, { name: 'pwn' }], ['DELETE', 'DELETE', `/api/categories?id=${acId}`], ['reorder', 'PUT', '/api/categories/reorder', { ids: [acId] }],
    ['PUT via body id', 'PUT', '/api/categories', { id: acId, isActive: false }]]) {
    const r = await req(path, { method, cookie: I.cookie, body });
    check(`N3 instructor category ${label} -> 403`, r.status === 403 || r.status === 401, `${r.status} ${errCode(r)}`);
}
const still = (await q('SELECT name, is_active FROM categories WHERE id=?', [acId]))[0];
check('N3 admin category unchanged', still && still.is_active === 1 && !/pwn/.test(still.name), JSON.stringify(still));
const ig = await req('/api/categories', { cookie: I.cookie });
check('N3 instructor can still read categories', ig.status === 200, `${ig.status}`);
await req(`/api/categories?id=${acId}`, { method: 'DELETE', cookie: admin });

// ---------------------------------------------------------------- N8 QR mint body
const { id: qc } = await makeCourse('n8');
const qr = await makeRound(qc);
for (const [label, opts, ok] of [['no body', {}, [200]], ['empty JSON {}', { body: {} }, [200]], ['invalid JSON', { raw: '{bad', headers: { 'content-type': 'application/json' } }, [400]],
    ['text/plain JSON', { raw: '{"regenerate":true}', headers: { 'content-type': 'text/plain' } }, [200, 400, 415]], ['array', { body: [1] }, [400]], ['regenerate "yes"', { body: { regenerate: 'yes' } }, [400]], ['unknown key', { body: { x: 1 } }, [400]]]) {
    const r = await req(`/api/admin/courses/${qc}/rounds/${qr}/qr`, { method: 'POST', cookie: admin, ...opts });
    check(`N8 QR mint ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r) || ''} coded=${typeof r.data?.error === 'object'}`);
}

// ---------------------------------------------------------------- N9 / N13 / N14
for (const qs of ['pageSize=101', 'pageSize=0', 'page=0', 'status=%27%20OR%201=1']) {
    const r = await req(`/api/admin/reports/learner-status?${qs}`, { cookie: admin });
    check(`N9 report ?${qs} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const instr = await session('demo-instructor');
const tl = await req('/api/admin/certificate-templates', { cookie: instr });
const keys = [...new Set((tl.data?.items || []).flatMap((t) => Object.keys(t)))];
check('N13 instructor template list is {id,name,isDefault} only', tl.status === 200 && keys.every((k) => ['id', 'name', 'isDefault'].includes(k)), `${tl.status} keys=${keys}`);
for (const [m, p, b] of [['POST', '/api/admin/certificate-templates', { name: 'x' }], ['GET', '/api/admin/certificate-templates/1'], ['PATCH', '/api/admin/certificate-templates/1', { name: 'x' }], ['DELETE', '/api/admin/certificate-templates/1'], ['POST', '/api/admin/certificate-templates/1/preview']]) {
    const r = await req(p, { method: m, cookie: instr, body: b });
    check(`N13 instructor ${m} ${p.replace('/api/admin/certificate-templates', '…')} -> 403`, r.status === 403, `${r.status}`);
}
const { id: rc } = await makeCourse('n14');
const rr = await makeRound(rc, { approval: 'admin' });
const P = await makeR4Learner('n14'); await enrol(P.cookie, rc, rr);
const pe = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [P.id, rc]))[0].id;
const reason = 'เหตุผล\u0007\u0000\u001b[31mred‮<b>x</b>';
const rj = await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: admin, body: { ids: [pe], status: 'rejected', reason } });
const stored = (await q('SELECT status_reason r FROM enrollments WHERE id=?', [pe]))[0]?.r;
check('N14 control chars stripped, 200', rj.status === 200 && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(String(stored)), `${rj.status} stored=${JSON.stringify(stored)}`);
note('N14 bidi override / markup kept (UI must escape)', `U+202E kept=${String(stored).includes('‮')} <b> kept=${String(stored).includes('<b>')}`);

// ---------------------------------------------------------------- media course items ownership
const ami = await req('/api/admin/media/items', { method: 'POST', cookie: admin, body: { title: 'QA-R5 admin clip', youtubeId: 'M7lc1UVf-VE' } });
const adminItem = ami.data?.item?.id ?? ami.data?.id;
const imi = await req('/api/admin/media/items', { method: 'POST', cookie: I.cookie, body: { title: 'QA-R5 instr clip', youtubeId: 'M7lc1UVf-VE' } });
const instrItem = imi.data?.item?.id ?? imi.data?.id;
const imc = await req('/api/admin/media/courses', { method: 'POST', cookie: I.cookie, body: { title: 'QA-R5 instr media course' } });
const instrMc = imc.data?.course?.id ?? imc.data?.id;
note('media setup', `adminItem=${adminItem}(${ami.status}) instrItem=${instrItem}(${imi.status}) instrMediaCourse=${instrMc}(${imc.status} ${errCode(imc) || ''})`);
if (instrMc) {
    const add = await req(`/api/admin/media/courses/${instrMc}/items`, { method: 'PUT', cookie: I.cookie, body: { mediaItemIds: [instrItem, adminItem] } });
    check('instructor cannot add an admin media item to own media course', add.status === 403, `${add.status} ${errCode(add)}`);
    const seeded = await req(`/api/admin/media/courses/${instrMc}/items`, { method: 'PUT', cookie: I.cookie, body: { mediaItemIds: [6] } });
    check('instructor cannot add a seeded (demo-instructor) item', seeded.status === 403, `${seeded.status} ${errCode(seeded)}`);
    const okAdd = await req(`/api/admin/media/courses/${instrMc}/items`, { method: 'PUT', cookie: I.cookie, body: { mediaItemIds: [instrItem] } });
    check('instructor adds own item', okAdd.status === 200, `${okAdd.status} ${errCode(okAdd)}`);
    const strs = await req(`/api/admin/media/courses/${instrMc}/items`, { method: 'PUT', cookie: I.cookie, body: { mediaItemIds: [String(adminItem)] } });
    check('string id for a foreign item also refused', strs.status === 403 || strs.status === 400, `${strs.status} ${errCode(strs)}`);
}
const foreignMc = await req('/api/admin/media/courses/6/items', { method: 'PUT', cookie: I.cookie, body: { mediaItemIds: [6, 7] } });
check('instructor cannot edit a foreign media course', foreignMc.status === 403, `${foreignMc.status} ${errCode(foreignMc)}`);

// ---------------------------------------------------------------- delete with enrolments
const { id: dc } = await makeCourse('del');
const dr = await makeRound(dc);
const E = await makeR4Learner('del'); await enrol(E.cookie, dc, dr);
const dRound = await req(`/api/admin/courses/${dc}/rounds/${dr}`, { method: 'DELETE', cookie: admin });
check('delete round with an active enrolment -> 409', dRound.status === 409, `${dRound.status} ${errCode(dRound)}`);
const dCourse = await req(`/api/admin/courses/${dc}`, { method: 'DELETE', cookie: admin });
check('delete course with an active enrolment -> 409', dCourse.status === 409, `${dCourse.status} ${errCode(dCourse)}`);
const eid = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [E.id, dc]))[0].id;
await req(`/api/enrollments/${eid}/cancel`, { method: 'POST', cookie: E.cookie });
const dCourse2 = await req(`/api/admin/courses/${dc}`, { method: 'DELETE', cookie: admin });
note('delete course with only a cancelled enrolment', `${dCourse2.status} ${errCode(dCourse2) || ''}`);

// ---------------------------------------------------------------- N6 compression on a QA course section with a known duration
const { id: vc } = await makeCourse('n6');
const vr = await makeRound(vc);
const sid = await addSection(vc);
const asset = await withDb(async (c) => {
    const org = (await c.query('SELECT organization_id o FROM courses WHERE id=?', [vc]))[0].o;
    const cols = (await c.query('SHOW COLUMNS FROM learning_assets')).map((x) => x.Field);
    const row = { organization_id: org, asset_type: 'video', title: 'QA-R5 video', metadata_json: JSON.stringify({ provider: 'youtube', youtubeId: 'M7lc1UVf-VE', durationSec: 600 }) };
    const use = Object.keys(row).filter((k) => cols.includes(k));
    const r = await c.query(`INSERT INTO learning_assets (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`, use.map((k) => row[k]));
    await c.query('UPDATE sections SET asset_id=? WHERE id=?', [r.insertId, sid]);
    return Number(r.insertId);
});
const V = await makeR4Learner('n6'); await enrol(V.cookie, vc, vr);
const b = (body) => req(`/api/learning/sections/${sid}/progress`, { method: 'POST', cookie: V.cookie, body });
await b({ watchedDelta: 20, positionSec: 20 });
const t0 = Date.now(); const codes = [];
for (let i = 0; i < 15; i += 1) { await sleep(3000); codes.push((await b({ watchedDelta: 300, positionSec: 600 })).status); }
const wall = (Date.now() - t0) / 1000;
const w = (await q('SELECT watched_seconds w FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.user_id=? AND lp.section_id=?', [V.id, sid]))[0]?.w;
const gained = Number(w) - 20;
check('N6 credited time <= 1.15x wall clock', gained <= wall * 1.15, `wall=${wall.toFixed(1)} credited=${gained.toFixed(1)} ratio=${(gained / wall).toFixed(2)} codes=${[...new Set(codes)]} asset=${asset}`);

console.log(`\nCreated: courses ${adminCourse},${ownCourse},${qc},${rc},${dc},${vc} quiz ${foreignQuiz} media ${adminItem},${instrItem},${instrMc} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);

// Required environment variables: QA_CHANGED_PASSWORD, QA_PASSWORD.
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 5: new surfaces since round 4.
 *  A. completion paths: book section (page-paced + last page), mixed book + document, media-bound course
 *     with a book section, cancelled/pending enrolments.            (WSTG-BUSL-04/06)
 *  B. forced password change (mcp claim): API/HEAD/override/trailing slash/touch/next bypasses. (WSTG-ATHN-09, WSTG-ATHZ-02)
 *  C. instructor questionnaire scope incl. results.                 (WSTG-ATHZ-02/04)
 *  D. media upload title (RFC 5987 header decoding).                (WSTG-INPV-15 header injection)
 *  E. certificate template numberFormat + image slot access.        (WSTG-INPV-01, WSTG-ATHZ-04)
 *  F. audit date filter validation, dashboard instructor scope.     (WSTG-BUSL-01, WSTG-ATHZ-02)
 * Refs: https://owasp.org/www-project-web-security-testing-guide/
 * Run from next-lms/ (dev server on :3000):  QA_TAG=r5 node e2e/qa-round5/r5-new.qa.mjs
 * Creates QA-R5-* courses/rounds/sections (DB insert only on QA courses), books, media item/course,
 * questionnaires, a template, qa-r5-* users. Seeded data is read only.
 */
import { BASE, check, note, summary, req, session, login, errCode, uniq, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, enrol } from '../qa-round2/fixtures.mjs';
import { makeCourse, makeRound, addSection } from '../qa-round4/course-fixture.mjs';
import { makeR4Learner as makeLearner, makeR4Instructor as makeInstructor } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000503027fa1b1d40000000049454e44ae426082', 'hex');
const PDF = Buffer.from('%PDF-1.4\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type /Page >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const multipart = async (path, parts, cookie = admin) => {
    const fd = new FormData(); for (const [n, bytes, type, name] of parts) fd.append(n, new Blob([bytes], { type }), name);
    const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { cookie }, body: fd });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, data: j };
};
const enrRow = async (userId, courseId) => (await q('SELECT id, status, progress_percent p FROM enrollments WHERE user_id=? AND course_id=?', [userId, courseId]))[0];
async function makeBook() {
    const id = (await req('/api/admin/books', { method: 'POST', cookie: admin, body: { title: 'QA-R5 book', author: 'qa', visibility: 'public_learners' } })).data?.book?.id;
    await multipart(`/api/admin/books/${id}/upload`, [['pdf', PDF, 'application/pdf', 'b.pdf']]);
    await req(`/api/admin/books/${id}/publish`, { method: 'POST', cookie: admin });
    return id;
}
const bindBook = (sectionId, bookId) => q('UPDATE sections SET book_id=? WHERE id=?', [bookId, sectionId]);

// ================================================================ A. completion paths
// A1: course with a book section (2 pages -> needs max(30, 20) = 30 s) and a plain document section
const { id: cA } = await makeCourse('book');
const rA = await makeRound(cA);
const bookId = await makeBook();
const sBook = await addSection(cA); await bindBook(sBook, bookId);
const sDoc = await addSection(cA);
const L = await makeLearner('book'); await enrol(L.cookie, cA, rA);
const beacon = (cookie, sid, body = { watchedDelta: 3600 }) => req(`/api/learning/sections/${sid}/progress`, { method: 'POST', cookie, body });
await beacon(L.cookie, sBook); await sleep(16000); await beacon(L.cookie, sBook); await sleep(17000);
const noLast = await beacon(L.cookie, sBook);
check('book section: 33 s of beacons without reaching the last page -> not completed', noLast.data?.section?.completed === false, JSON.stringify(noLast.data?.section));
const jump = await req(`/api/books/${bookId}/progress`, { method: 'PUT', cookie: L.cookie, body: { page: 2 } });
note('reader PUT jumps straight to the last page (no pacing in the PUT itself)', `${jump.status} ${JSON.stringify(jump.data?.progress || {})}`);
const afterJump = await beacon(L.cookie, sBook);
check('book section completes only after time + last page', afterJump.data?.section?.completed === true, JSON.stringify(afterJump.data?.section));
const e1 = await enrRow(L.id, cA);
check('mixed course: book done, document not -> course not completed / < 100', e1.status !== 'completed' && Number(e1.p) < 100, JSON.stringify(e1));
const L2 = await makeLearner('book2'); await enrol(L2.cookie, cA, rA);
await req(`/api/books/${bookId}/progress`, { method: 'PUT', cookie: L2.cookie, body: { page: 2 } });
const fast = await beacon(L2.cookie, sBook); await sleep(3000); const fast2 = await beacon(L2.cookie, sBook);
check('book section: last page + 3 s -> not completed', fast2.data?.section?.completed === false, `${JSON.stringify(fast.data?.section?.watchedSeconds)} -> ${JSON.stringify(fast2.data?.section)}`);
const parB = await Promise.all(Array.from({ length: 10 }, () => beacon(L2.cookie, sBook)));
const wB = (await q('SELECT watched_seconds w FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.user_id=? AND lp.section_id=?', [L2.id, sBook]))[0]?.w;
check('parallel x10 book beacons stay near wall clock', Number(wB) <= 25, `w=${wB} codes=${[...new Set(parB.map((r) => r.status))]}`);
// cancelled + pending
const C = await makeLearner('cancel'); await enrol(C.cookie, cA, rA);
await req(`/api/enrollments/${(await enrRow(C.id, cA)).id}/cancel`, { method: 'POST', cookie: C.cookie });
const cb = await beacon(C.cookie, sBook);
check('cancelled enrolment: section beacon refused', cb.status === 403, `${cb.status} ${errCode(cb)}`);
const rPend = await makeRound(cA, { approval: 'admin' });
const P = await makeLearner('pend'); await enrol(P.cookie, cA, rPend);
const pb = await beacon(P.cookie, sDoc);
check('pending enrolment: section beacon refused', pb.status === 403, `${pb.status} ${errCode(pb)}`);

// A2: media-bound course with a book section; media item 30 s
const it = await req('/api/admin/media/items', { method: 'POST', cookie: admin, body: { title: 'QA-R5 clip', youtubeId: 'M7lc1UVf-VE' } });
const itemId = it.data?.item?.id ?? it.data?.id;
await q('UPDATE media_items SET duration_sec=30 WHERE id=?', [itemId]);
const mc = await req('/api/admin/media/courses', { method: 'POST', cookie: admin, body: { title: 'QA-R5 media course' } });
const mcId = mc.data?.course?.id ?? mc.data?.id;
await req(`/api/admin/media/courses/${mcId}/items`, { method: 'PUT', cookie: admin, body: { mediaItemIds: [itemId] } });
const { id: cM } = await makeCourse('media');
await q('UPDATE courses SET media_course_id=? WHERE id=?', [mcId, cM]);
const rM = await makeRound(cM);
const book2 = await makeBook();
const sMB = await addSection(cM); await bindBook(sMB, book2);
const M = await makeLearner('media'); await enrol(M.cookie, cM, rM);
const prog = (cookie, body) => req('/api/media/progress', { method: 'POST', cookie, body: { mediaCourseId: mcId, mediaItemId: itemId, ...body } });
let last = null;
for (let i = 0; i < 9; i += 1) { last = await prog(M.cookie, { position: Math.min(30, (i + 1) * 6), watchedDelta: 6 }); await sleep(6000); }
note('media progress after ~54 s', `${last.status} ${JSON.stringify(last.data?.progress)} courseCompleted=${last.data?.courseCompleted}`);
const eM = await enrRow(M.id, cM);
check('media complete but book section open -> course not completed / < 100', eM.status !== 'completed' && Number(eM.p) < 100, `${JSON.stringify(eM)} media=${JSON.stringify(last.data?.progress)}`);
const mbDoc = await beacon(M.cookie, sMB);
note('book section beacon in a media-bound course', `${mbDoc.status} ${errCode(mbDoc) || ''}`);
const Mc = await makeLearner('mediacan'); await enrol(Mc.cookie, cM, rM);
await req(`/api/enrollments/${(await enrRow(Mc.id, cM)).id}/cancel`, { method: 'POST', cookie: Mc.cookie });
const mcan = await prog(Mc.cookie, { position: 5, watchedDelta: 5 });
check('cancelled enrolment: media progress refused', mcan.status === 403, `${mcan.status} ${errCode(mcan)}`);

// ================================================================ B. forced password change (mcp)
const U = `qa-r5-mcp-${uniq()}`; const PW = QA_PASSWORD;
const cu = await req('/api/users', { method: 'POST', cookie: admin, body: { username: U, email: `${U}@example.test`, password: PW, mustChangePassword: true } });
createdUsers.push(`${cu.data?.user?.id}:${U}`);
const m = (await login(U, PW));
check('login with mustChangePassword returns a session', !!m.cookie, `${m.status} ${errCode(m) || ''}`);
const mc1 = m.cookie;
for (const [label, path, opts] of [['GET /api/notes', '/api/notes', {}], ['HEAD /api/notes', '/api/notes', { method: 'HEAD', json: false }], ['trailing slash', '/api/notes/', {}], ['double slash', '//api/notes', {}],
    ['encoded', '/api/%6eotes', {}], ['upper case', '/API/notes', {}], ['override header', '/api/notes', { method: 'POST', headers: { 'x-http-method-override': 'GET' } }], ['auth/me', '/api/auth/me', {}],
    ['auth/touch', '/api/auth/touch', { method: 'POST' }], ['me/profile PATCH', '/api/me/profile', { method: 'PATCH', body: { firstName: 'x' } }], ['me/password/ trailing', '/api/me/password/', { method: 'POST', body: {} }],
    ['dotted id', '/api/courses/53.0', {}], ['lesson image (static ext)', '/api/lesson-packages/1/images/00000000-0000-0000-0000-000000000000.png', { json: false }]]) {
    const r = await req(path, { cookie: mc1, ...opts });
    const minted = (r.setCookie || []).some((c) => /lms_session=ey/.test(c));
    const blocked = r.status === 403 || (r.status >= 300 && r.status < 400 && /change-password/.test(r.headers.get('location') || '')) || r.status === 404 || r.status === 308;
    check(`mcp ${label}: blocked and no new session cookie`, blocked && !minted, `${r.status} ${errCode(r) || ''} ${r.headers.get('location') || ''} minted=${minted}`);
}
for (const p of ['/dashboard', '/dashboard/', '/courses', '/login?next=//evil.example', '/profile', '/admin-dashboard']) {
    const r = await req(p, { cookie: mc1, json: false });
    const loc = r.headers.get('location') || '';
    note(`mcp page ${p}`, `${r.status} ${loc}`);
    check(`mcp page ${p}: not served, no off-site redirect`, (r.status !== 200 || p.startsWith('/login')) && !/evil\.example/.test(loc), `${r.status} ${loc}`);
}
const bad = await req('/api/me/password', { method: 'POST', cookie: mc1, body: { currentPassword: PW, newPassword: 'short' } });
check('mcp: weak new password refused', bad.status === 400, `${bad.status} ${errCode(bad)}`);
const same = await req('/api/me/password', { method: 'POST', cookie: mc1, body: { currentPassword: PW, newPassword: PW } });
note('mcp: new password equal to the old one', `${same.status} ${errCode(same) || ''}`);
const NEW = QA_CHANGED_PASSWORD;
const chg = await req('/api/me/password', { method: 'POST', cookie: same.status === 200 ? `lms_session=${(same.setCookie.join(',').match(/lms_session=([^;\s,]+)/) || [])[1]}` : mc1, body: { currentPassword: PW, newPassword: NEW } });
const newCookie = `lms_session=${(chg.setCookie.join(',').match(/lms_session=([^;\s,]+)/) || [])[1]}`;
const after = await req('/api/notes', { cookie: newCookie });
const oldAfter = await req('/api/notes', { cookie: mc1 });
const flag = (await q('SELECT must_change_password f FROM users WHERE username=?', [U]))[0]?.f;
check('mcp cleared by me/password: new cookie works, old one dead, DB flag false', chg.status === 200 && after.status === 200 && oldAfter.status === 401 && !flag, `chg=${chg.status} new=${after.status} old=${oldAfter.status} flag=${flag}`);

// ================================================================ C. instructor questionnaire scope
const I = await makeInstructor('qi'); const I2 = await makeInstructor('qi2');
const qBody = { title: 'QA-R5 แบบสอบถาม', enabled: true, requiredForCertificate: false, sections: [{ title: 'ส่วน 1', questions: [{ type: 'TEXT', text: 'ความเห็น', required: false }] }] };
const aq = await req('/api/admin/questionnaires', { method: 'POST', cookie: admin, body: qBody });
const aqId = aq.data?.questionnaire?.id ?? aq.data?.id;
const { id: cQ } = await makeCourse('qn', { instructorIds: [36, I.id] });
const bind = await req(`/api/admin/courses/${cQ}/questionnaire`, { method: 'PUT', cookie: admin, body: { questionnaireId: aqId } });
note('setup questionnaire', `q=${aqId} (${aq.status} ${errCode(aq) || ''}) course=${cQ} bind=${bind.status} ${errCode(bind) || ''}`);
for (const [who, cookie] of [['assigned instructor', I.cookie], ['unrelated instructor', I2.cookie]]) {
    const g = await req(`/api/admin/questionnaires/${aqId}`, { cookie });
    const res = await req(`/api/admin/questionnaires/${aqId}/results`, { cookie });
    const resC = await req(`/api/admin/questionnaires/${aqId}/results?courseId=53`, { cookie });
    const pv = await req(`/api/admin/questionnaires/${aqId}/preview`, { cookie });
    const put = await req(`/api/admin/questionnaires/${aqId}`, { method: 'PATCH', cookie, body: { title: 'pwn' } });
    const del = await req(`/api/admin/questionnaires/${aqId}`, { method: 'DELETE', cookie });
    note(`${who} on admin questionnaire`, `GET=${g.status} results=${res.status} results(course 53)=${resC.status} preview=${pv.status} PATCH=${put.status} DELETE=${del.status}`);
    if (who === 'unrelated instructor') check('unrelated instructor: no read/results/write on an admin questionnaire', [g, res, resC, pv, put, del].every((r) => [403, 404].includes(r.status)), `${[g, res, resC, pv, put, del].map((r) => r.status)}`);
    else check('assigned instructor: may read, may not edit/delete an admin-owned questionnaire shared by other courses', [403, 404].includes(put.status) && [403, 404].includes(del.status), `PATCH=${put.status} DELETE=${del.status}`);
}
const seededRes = await req('/api/admin/questionnaires/1/results', { cookie: I2.cookie });
check('unrelated instructor cannot read seeded questionnaire 1 results (free-text answers)', [403, 404].includes(seededRes.status), `${seededRes.status} questions=${(seededRes.data?.questions || []).length}`);
const list = await req('/api/admin/questionnaires?pageSize=50', { cookie: I2.cookie });
check('unrelated instructor list excludes admin questionnaires', !JSON.stringify(list.data || {}).includes(`"id":${aqId},`), `${list.status} total=${list.data?.total}`);

// ================================================================ D. media upload title header
for (const [label, headers, expect] of [['plain with %0d%0a', { 'x-media-title': 'a%0d%0aSet-Cookie:%20x=1' }, 'no-ctl'], ['RFC 5987 CRLF', { 'x-media-title*': "UTF-8''a%0D%0AX-Evil:%201" }, 'no-ctl'],
    ['RFC 5987 NUL', { 'x-media-title*': "UTF-8''a%00b" }, 'no-ctl'], ['RFC 5987 bidi', { 'x-media-title*': "UTF-8''%E2%80%AEevil" }, 'info'], ['RFC 5987 bad charset', { 'x-media-title*': "ISO-8859-1''abc" }, '400'],
    ['RFC 5987 Thai', { 'x-media-title*': "UTF-8''%E0%B8%AA%E0%B8%B7%E0%B9%88%E0%B8%AD" }, 'ok'], ['plain "100% Excel"', { 'x-media-title': '100% Excel' }, 'ok'], ['121 chars', { 'x-media-title': 'a'.repeat(121) }, '400']]) {
    const mp4 = Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d6d703431', 'hex'), Buffer.alloc(64)]);
    const r = await fetch(`${BASE}/api/admin/media/items/upload`, { method: 'POST', headers: { cookie: admin, 'content-type': 'video/mp4', ...headers }, body: mp4 });
    const j = await r.json().catch(() => ({}));
    const title = j?.title ?? j?.item?.title;
    if (expect === 'no-ctl') check(`media title ${label}: no control chars stored`, r.status === 400 || !/[\u0000-\u001f\u007f]/.test(String(title ?? '')), `${r.status} ${JSON.stringify(title)}`);
    else if (expect === '400') check(`media title ${label} -> 400`, r.status === 400, `${r.status} ${j?.error?.code}`);
    else note(`media title ${label}`, `${r.status} ${JSON.stringify(title)} ${j?.error?.code || ''}`);
}

// ================================================================ E. template numberFormat + image slot
for (const [label, nf, ok] of [['no {number}', 'GSU-{year}', 400], ['unknown token', '{number}-{evil}', 400], ['121 chars', `${'x'.repeat(114)}{number}`, 400], ['HTML', '<img src=x onerror=alert(1)>{number}', 'info'], ['braces', '{{number}}', 400], ['ok', 'GSU-{year}-{number}', 200], ['$&', '$&{number}$1', 'info']]) {
    const r = await req('/api/admin/certificate-templates', { method: 'POST', cookie: admin, body: { name: `QA-R5 nf ${label}`, fields: (await req('/api/admin/certificate-templates/1', { cookie: admin })).data?.template?.fields, numberFormat: nf } });
    if (ok === 'info') note(`numberFormat ${label}`, `${r.status} ${errCode(r) || ''} (renderer HTML-escapes fields)`);
    else check(`numberFormat ${label} -> ${ok}`, r.status === ok || (ok === 200 && r.status === 201), `${r.status} ${errCode(r) || ''} ${r.data?.error?.field || ''}`);
    if (r.data?.template?.id) await req(`/api/admin/certificate-templates/${r.data.template.id}`, { method: 'DELETE', cookie: admin });
}
const instr = await session('demo-instructor');
for (const [who, cookie] of [['instructor', instr], ['learner', L.cookie], ['anonymous', undefined]]) {
    const r = await req('/api/admin/certificate-templates/1/images/background', { cookie, json: false });
    check(`template image slot ${who} -> 401/403/404`, [401, 403, 404].includes(r.status), `${r.status}`);
}
for (const p of ['/api/admin/certificate-templates/1/images/..%2F..%2F.env.local', '/api/admin/certificate-templates/1/images/evil', '/api/admin/certificate-templates/1.0/images/background', '/api/admin/certificate-templates/99999/images/background']) {
    const r = await req(p, { cookie: admin, json: false });
    check(`template image slot ${p.slice(34)} -> 404`, r.status === 404, `${r.status}`);
}

// ================================================================ F. audit filter + dashboard scope
for (const qs of ['from=2026-13-40', 'from=abc', 'from=2026-11-14&until=2026-11-01', 'until=9999-99-99', "from=2026-11-01'%20OR%201=1", 'limit=100000', 'page=0']) {
    const r = await req(`/api/admin/audit?${qs}`, { cookie: admin });
    check(`audit ?${qs.slice(0, 30)} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const okA = await req('/api/admin/audit?from=2026-11-01&until=2026-11-30', { cookie: admin });
check('audit valid range -> 200', okA.status === 200, `${okA.status}`);
const dI2 = await req('/api/admin/dashboard?range=30d', { cookie: I2.cookie });
const dJson = JSON.stringify(dI2.data || {});
check('dashboard instructor (no courses): zero KPIs, no pending items, no topCourses', dI2.status === 200 && Object.values(dI2.data?.kpis || {}).every((v) => !v) && !(dI2.data?.pendingApprovals || dI2.data?.pending || []).length && !(dI2.data?.topCourses || []).length, dJson.slice(0, 200));
const dI = await req('/api/admin/dashboard?range=30d', { cookie: I.cookie });
const foreign = (dI.data?.topCourses || []).concat(dI.data?.pendingApprovals || dI.data?.pending || []).filter((x) => x.courseId && x.courseId !== cQ);
check('dashboard assigned instructor: only own course rows', dI.status === 200 && foreign.length === 0, `foreign=${JSON.stringify(foreign).slice(0, 160)}`);
const dKeys = [...new Set(JSON.stringify(dI.data || {}).match(/"(email|username|phone|passwordHash)"/g) || [])];
check('dashboard has no identity keys', !dKeys.length, dKeys.join(','));

console.log(`\nCreated: courses ${cA},${cM},${cQ} rounds ${rA},${rPend},${rM} sections ${sBook},${sDoc},${sMB} books ${bookId},${book2} media ${itemId},${mcId} questionnaire ${aqId} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);

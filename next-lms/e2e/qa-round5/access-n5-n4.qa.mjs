/*
 * QA round 5 (copy of the round-4 script, run with QA_TAG=r5): N5 (PENDING / rejected / outside-window learners on packages, package images and
 * course_only books incl. Range + shelf) and N4 (book storage names never leave the server; new
 * create -> upload -> publish flow; server-only fields).
 * Technique refs: OWASP WSTG-ATHZ-02 (bypassing authorization schema), WSTG-ATHZ-04 (IDOR),
 * WSTG-INPV-12/WSTG-BUSL-07 (mass assignment of server-owned fields).
 * Run from next-lms/:  QA_TAG=r5 node e2e/qa-round5/access-n5-n4.qa.mjs
 * Creates: QA-R5 courses/rounds, a package with an image, books "QA-R5 …", qa-r5-* users.
 */
import { BASE, check, note, summary, req, errCode, sensitiveKeys } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, enrol } from '../qa-round2/fixtures.mjs';
import { makeCourse, makeRound, addSection } from '../qa-round4/course-fixture.mjs';
import { makeR4Learner, makeR4Instructor } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const { id: courseId, admin } = await makeCourse('n5');
const rOpen = await makeRound(courseId);
const rApproval = await makeRound(courseId, { approval: 'admin' });
const rPast = await makeRound(courseId, { learnStart: -30, learnEnd: -1 });
const rFuture = await makeRound(courseId, { learnStart: 3, learnEnd: 30 });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000503027fa1b1d40000000049454e44ae426082', 'hex');
const multipart = async (path, parts, cookie = admin) => {
    const fd = new FormData(); for (const [n, bytes, type, name] of parts) fd.append(n, new Blob([bytes], { type }), name);
    const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { cookie }, body: fd });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, data: j, text: t };
};
// package with an image
const pk = await req('/api/admin/lesson-packages', { method: 'POST', cookie: admin, body: { title: 'QA-R5 n5 package', courseId } });
const pkgId = pk.data?.package?.id ?? pk.data?.id;
const img = await multipart(`/api/admin/lesson-packages/${pkgId}/images`, [['image', PNG, 'image/png', 'a.png']]);
const imageRef = img.data?.imageRef;
await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# รูป', imageRefs: imageRef ? [imageRef] : [] } });
await req(`/api/admin/lesson-packages/${pkgId}/publish`, { method: 'POST', cookie: admin });
await addSection(courseId, { lessonPackageId: pkgId });
// books: new flow
const pdf = Buffer.from('%PDF-1.4\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type /Page >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
for (const [label, extra] of [['pdfPath', { pdfPath: 'phase6-book-demo.pdf' }], ['pageCount', { pageCount: 9 }], ['coverPath', { coverPath: 'x.png' }], ['pdf_path snake', { pdf_path: 'phase6-book-demo.pdf' }], ['PDFPATH case', { PdfPath: 'phase6-book-demo.pdf' }]]) {
    const r = await req('/api/admin/books', { method: 'POST', cookie: admin, body: { title: 'QA-R5 x', author: 'x', visibility: 'hidden', ...extra } });
    check(`book create with ${label} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
    if (r.status === 201) note('stray book created', String(r.data?.book?.id));
}
const mk = async (visibility) => (await req('/api/admin/books', { method: 'POST', cookie: admin, body: { title: `QA-R5 ${visibility}`, author: 'คิวเอ', visibility } })).data?.book?.id;
const bCourse = await mk('course_only'); const bPub = await mk('public_learners');
const pubEarly = await req(`/api/admin/books/${bCourse}/publish`, { method: 'POST', cookie: admin });
check('publish without a PDF -> 409 PDF_REQUIRED', pubEarly.status === 409 && errCode(pubEarly) === 'PDF_REQUIRED', `${pubEarly.status} ${errCode(pubEarly)}`);
for (const id of [bCourse, bPub]) {
    const u = await multipart(`/api/admin/books/${id}/upload`, [['pdf', pdf, 'application/pdf', 'b.pdf'], ['cover', PNG, 'image/png', 'c.png']]);
    const p = await req(`/api/admin/books/${id}/publish`, { method: 'POST', cookie: admin });
    note(`book ${id} upload/publish`, `${u.status} ${u.data?.error?.code || ''} ${JSON.stringify(u.data?.book || {})} / ${p.status}`);
}
const patchPath = await req(`/api/admin/books/${bPub}`, { method: 'PATCH', cookie: admin, body: { pdfPath: 'phase6-book-demo.pdf' } });
check('PATCH pdfPath -> 400 FIELD_SERVER_ONLY', patchPath.status === 400 && errCode(patchPath) === 'FIELD_SERVER_ONLY', `${patchPath.status} ${errCode(patchPath)}`);
await req(`/api/admin/books/${bCourse}/courses`, { method: 'PUT', cookie: admin, body: { courseIds: [courseId] } });
const I2 = await makeR4Instructor('n4i');
const i2 = await req('/api/admin/books', { method: 'POST', cookie: I2.cookie, body: { title: 'QA-R5 i2', author: 'x', visibility: 'public_learners', pdfPath: 'phase6-book-demo.pdf' } });
check('instructor create with pdfPath -> 400', i2.status === 400, `${i2.status} ${errCode(i2)}`);

// learners in each state
const users = {};
users.active = await makeR4Learner('act'); await enrol(users.active.cookie, courseId, rOpen);
users.pending = await makeR4Learner('pend'); await enrol(users.pending.cookie, courseId, rApproval);
users.rejected = await makeR4Learner('rej'); await enrol(users.rejected.cookie, courseId, rApproval);
const rejEnr = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [users.rejected.id, courseId]))[0].id;
const rj = await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: admin, body: { ids: [rejEnr], status: 'rejected', reason: 'qa' } });
users.expired = await makeR4Learner('exp'); const ee = await enrol(users.expired.cookie, courseId, rPast);
users.future = await makeR4Learner('fut'); const ef = await enrol(users.future.cookie, courseId, rFuture);
users.cancelled = await makeR4Learner('can'); await enrol(users.cancelled.cookie, courseId, rOpen);
const cEnr = (await q('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [users.cancelled.id, courseId]))[0].id;
await req(`/api/enrollments/${cEnr}/cancel`, { method: 'POST', cookie: users.cancelled.cookie });
users.outsider = await makeR4Learner('out');
note('enrolment states', JSON.stringify(await q('SELECT u.username, e.status FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=?', [courseId])) + ` reject=${rj.status} expiredEnrol=${ee.status} futureEnrol=${ef.status}`);
for (const [state, u] of Object.entries(users)) {
    const ok = state === 'active';
    const pkg = await req(`/api/lesson-packages/${pkgId}`, { cookie: u.cookie });
    const im = imageRef ? await req(`/api/lesson-packages/${pkgId}/images/${imageRef}`, { cookie: u.cookie, json: false }) : { status: 'n/a' };
    const bm = await req(`/api/books/${bCourse}`, { cookie: u.cookie });
    const bf = await req(`/api/books/${bCourse}/file`, { cookie: u.cookie, json: false, headers: { range: 'bytes=0-4' } });
    const shelf = await req('/api/books?limit=100', { cookie: u.cookie });
    const listed = (shelf.data?.items || []).some((b) => b.id === bCourse);
    const res = [pkg.status, im.status, bm.status, bf.status];
    check(`${state}: package/image/book meta/book Range -> ${ok ? 'allowed' : 'refused'}; shelf ${ok ? 'lists' : 'hides'} course book`,
        (ok ? res.every((s) => s === 200 || s === 206) : res.every((s) => s === 403 || s === 404)) && listed === ok, `${res.join('/')} shelf=${listed}`);
}
// N4 deep scan: every book payload, learner + admin
const STORAGE = /pdfPath|coverPath|filePath|storage|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg|webp)|phase6-book-demo/i;
for (const [who, cookie, paths] of [['learner', users.active.cookie, ['/api/books?limit=100', `/api/books/${bCourse}`, `/api/books/${bPub}`, `/api/books/${bPub}/progress`]],
    ['admin', admin, ['/api/admin/books', `/api/admin/books/${bPub}`, `/api/books/${bPub}`]], ['instructor 2', I2.cookie, ['/api/admin/books']]]) {
    for (const p of paths) {
        const r = await req(p, { cookie });
        const m = r.text.match(STORAGE);
        check(`${who} ${p}: no storage names`, !m, `${r.status} ${m ? m[0] : ''} keys=${[...sensitiveKeys(r.data)].slice(0, 3)}`);
    }
}
const cov = await req(`/api/books/${bPub}/cover`, { cookie: users.active.cookie, json: false });
note('book cover', `${cov.status} ${cov.headers.get('content-type')} nosniff=${cov.headers.get('x-content-type-options')}`);
const r206 = await req(`/api/books/${bPub}/file`, { cookie: users.outsider.cookie, json: false, headers: { range: 'bytes=0-4' } });
check('public book Range for any learner -> 206 %PDF-', r206.status === 206 && r206.buf.toString() === '%PDF-', `${r206.status} ${r206.buf.toString().slice(0, 5)}`);
console.log(`\nCreated: course ${courseId} rounds ${rOpen},${rApproval},${rPast},${rFuture} package ${pkgId} books ${bCourse},${bPub} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);

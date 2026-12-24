/*
 * QA round 7 helpers: qa-r7-* fixtures (users, courses, packages, books) on the
 * dev server at QA_BASE (default http://localhost:3005), plus a result recorder.
 * Reuses the phase7 HTTP/DB helpers. Never prints cookies, tokens or .env values.
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { req, session, login, errCode, one, sql, randIp, BASE } from '../phase7/lib/core.mjs';

export { req, session, login, errCode, one, sql, randIp, BASE };
// Throwaway-account password, from the environment (never written in files).
export const QA_PW = process.env.QA_PASSWORD;
if (!QA_PW) throw new Error('QA_PASSWORD is required.');
export const RUN7 = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
export const TAG7 = `QA-R7-${RUN7.toUpperCase()}`;
export const OUT = process.env.QA_R7_OUT || 'C:/Users/Haroon/AppData/Local/Temp/claude/s/324780344305/scratchpad/qa-r7';
fs.mkdirSync(OUT, { recursive: true });

/* ---------------------------------------------------------------- recorder */
const results = [];
export function rec(group, id, what, r, pass, note = '') {
    const status = r?.status ?? r;
    const code = r && typeof r === 'object' ? errCode(r) : undefined;
    const row = { group, id, what, status, code: code ?? null, pass: Boolean(pass), note: String(note).slice(0, 900) };
    results.push(row);
    console.log(`${row.pass ? 'PASS' : 'FAIL'} ${group}/${id} :: ${what} -> ${status}${code ? ` ${code}` : ''}${note ? ` | ${row.note}` : ''}`);
    return row;
}
export const in_ = (v, list) => (Array.isArray(list) ? list : [list]).includes(v);
export function saveResults(name) {
    const file = path.join(OUT, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(results, null, 1));
    const f = results.filter((x) => !x.pass);
    console.log(`\n== ${name}: ${results.length - f.length} PASS, ${f.length} FAIL (saved ${file})`);
    for (const x of f) console.log(`  FAIL ${x.group}/${x.id} ${x.what} -> ${x.status} ${x.code || ''} ${x.note}`);
    return results;
}

/* ---------------------------------------------------------------- fixtures */
const created = { users: [], courses: [], late: [], files: [] };
let seq = 0;
const next = () => { seq += 1; return seq; };
export const day = (d) => new Date(Date.now() + d * 864e5).toISOString();
export const admin = () => session('demo-admin');

export async function mkUser(role = 'LEARNER', prefix = 'u') {
    const a = await admin();
    const n = next();
    const username = `qa-r7-${RUN7}-${prefix}${n}`;
    const email = `${username}@example.test`;
    const r = await req('/api/users', { method: 'POST', cookie: a, body: { username, email, password: QA_PW, fullName: `คิวเออาร์เจ็ด ${prefix}${n}`, role } });
    if (r.status !== 200 || !r.data?.user?.id) throw new Error(`user create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 160)}`);
    const u = { id: r.data.user.id, username, email, password: QA_PW, role };
    created.users.push(u);
    const l = await login(username, QA_PW);
    if (!l.cookie) throw new Error(`login failed ${l.status} ${errCode(l)}`);
    u.cookie = l.cookie;
    return u;
}
export function trackUser(u) { created.users.push(u); }

export async function categoryId() {
    return (await one("SELECT id FROM categories WHERE code='DEMO-OFFICE'"))?.id ?? (await one('SELECT id FROM categories ORDER BY id LIMIT 1')).id;
}
/** A course created by `cookie` (default demo-admin), instructors = instructorIds. */
export async function mkCourse({ cookie, instructorIds = [36], extra = {} } = {}) {
    const owner = cookie || await admin();
    const n = next();
    const body = {
        courseCode: `${TAG7}-C${n}`, title: `${TAG7} หลักสูตร ${n}`, titleEn: `${TAG7} course ${n}`, categoryId: await categoryId(), type: 'CLASSROOM',
        description: '<p>qa round 7</p>', instructorIds, status: 'active', visibility: 'public', approval: 'auto', certificate: 'none', ...extra,
    };
    const r = await req('/api/admin/courses', { method: 'POST', cookie: owner, body });
    const id = r.data?.course?.id ?? r.data?.id;
    if (!id) throw new Error(`course create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 200)}`);
    created.courses.push(id);
    return { id, body };
}
export async function mkRound(courseId, { cookie, approval = 'auto', extra = {} } = {}) {
    const owner = cookie || await admin();
    const n = next();
    const body = {
        code: `${TAG7}-R${n}`, name: `${TAG7} round ${n}`, detail: '<p>qa</p>', registrationStart: day(-2), registrationEnd: day(5),
        learningStart: day(-1), learningEnd: day(30), status: 'active', visibility: 'public', approval, certificate: 'none', ...extra,
    };
    const r = await req(`/api/admin/courses/${courseId}/rounds`, { method: 'POST', cookie: owner, body });
    const id = r.data?.round?.id ?? r.data?.id;
    if (!id) throw new Error(`round create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 200)}`);
    return { id, body };
}
export async function mkSection(courseId, { cookie, sectionType = 'lesson', extra = {} } = {}) {
    const owner = cookie || await admin();
    const r = await req('/api/courses/sections', { method: 'POST', cookie: owner, body: { courseId, name: `${TAG7} section ${next()}`, sectionType, status: 'active', isPublic: true, ...extra } });
    const id = r.data?.section?.id;
    if (!id) throw new Error(`section create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 200)}`);
    return { id: Number(id), r };
}
export const enrol = (cookie, courseId, cohortId) => req('/api/enrollments', { method: 'POST', cookie, body: { courseId, cohortId } });

const AP = '/api/admin/lesson-packages';
/** A lesson package (quiz-only: one single-choice question) on courseId, owned by `cookie`. */
export async function mkPackage(courseId, { cookie, publish = true, content = false } = {}) {
    const owner = cookie || await admin();
    const pk = await req(AP, { method: 'POST', cookie: owner, body: { title: `${TAG7} บทเรียน ${next()}`, courseId } });
    if (![200, 201].includes(pk.status)) throw new Error(`package ${pk.status} ${errCode(pk)} ${pk.text.slice(0, 160)}`);
    const id = Number(pk.data.package?.id ?? pk.data.id);
    created.late.unshift(async (a) => { await req(`${AP}/${id}/unpublish`, { method: 'POST', cookie: a, body: {} }); await req(`${AP}/${id}`, { method: 'DELETE', cookie: a }); });
    if (content) await req(`${AP}/${id}/pages`, { method: 'POST', cookie: owner, body: { type: 'content', markdown: '# หน้า 1' } });
    const qp = await req(`${AP}/${id}/pages`, { method: 'POST', cookie: owner, body: { type: 'quiz', questions: [{ type: 'single', question: 'ข้อ 1', options: ['ก', 'ข'], correctAnswers: ['ข'] }] } });
    if (![200, 201].includes(qp.status)) throw new Error(`package page ${qp.status} ${qp.text.slice(0, 160)}`);
    const quizPageId = Number((qp.data.page ?? qp.data).id);
    if (publish) {
        const p = await req(`${AP}/${id}/publish`, { method: 'POST', cookie: owner, body: {} });
        if (p.status !== 200) throw new Error(`package publish ${p.status} ${p.text.slice(0, 200)}`);
    }
    return { id, quizPageId };
}

const AB = '/api/admin/books';
export const pdfBytes = (pages = 2) => Buffer.from(`%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj`).join('\n')}\ntrailer << /Root 1 0 R >>\n%%EOF\n`);
export const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
export async function bookUpload(cookie, id, bytes, field = 'pdf', type = 'application/pdf') {
    const fd = new FormData(); fd.append(field, new Blob([bytes], { type }), field === 'pdf' ? 'b.pdf' : 'c.png');
    return req(`${AB}/${id}/upload`, { method: 'POST', cookie, form: fd });
}
export async function mkBook({ cookie, visibility = 'course_only', publish = true } = {}) {
    const owner = cookie || await admin();
    const b = await req(AB, { method: 'POST', cookie: owner, body: { title: `${TAG7} หนังสือ ${next()}`, author: 'คิวเอ', visibility } });
    const id = Number(b.data?.book?.id);
    if (!id) throw new Error(`book ${b.status} ${b.text.slice(0, 160)}`);
    created.late.unshift(async (a) => {
        await req(`${AB}/${id}/courses`, { method: 'PUT', cookie: a, body: { courseIds: [] } });
        const d = await req(`${AB}/${id}`, { method: 'DELETE', cookie: a });
        if (![204, 404].includes(d.status)) throw new Error(`book ${id} delete ${d.status} ${errCode(d)}`);
    });
    if (publish) {
        const up = await bookUpload(owner, id, pdfBytes(2));
        if (up.status !== 200) throw new Error(`book upload ${up.status} ${up.text.slice(0, 160)}`);
        const p = await req(`${AB}/${id}/publish`, { method: 'POST', cookie: owner, body: {} });
        if (p.status !== 200) throw new Error(`book publish ${p.status} ${p.text.slice(0, 160)}`);
    }
    return { id };
}
export function onLate(fn) { created.late.push(fn); }
export function trackFile(f) { created.files.push(f); }

export async function cleanup() {
    const a = await admin();
    const left = [];
    // Unbind every section of our courses first so packages/books can be removed.
    for (const id of created.courses) await sql('UPDATE sections SET lesson_package_id=NULL, book_id=NULL WHERE course_id=?', [id]).catch(() => {});
    for (const fn of created.late) { try { await fn(a); } catch (e) { left.push(`late: ${e.message}`); } }
    for (const id of [...created.courses].reverse()) {
        const enr = await sql("SELECT id FROM enrollments WHERE course_id=? AND status<>'cancelled'", [id]);
        for (const e of enr) await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: a, body: {} });
        let d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: a });
        if (d.status === 409) {
            const c = await one('SELECT course_code c FROM courses WHERE id=?', [id]);
            if (c && String(c.c).startsWith('QA-R7-')) {
                await sql("DELETE c FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id WHERE e.course_id=?", [id]).catch(() => {});
                await sql("DELETE qa FROM quiz_attempt_questions qa JOIN quiz_attempts t ON t.id=qa.attempt_id JOIN enrollments e ON e.id=t.enrollment_id WHERE e.course_id=?", [id]).catch(() => {});
                await sql("DELETE t FROM quiz_attempts t JOIN enrollments e ON e.id=t.enrollment_id WHERE e.course_id=?", [id]).catch(() => {});
                await sql("DELETE lp FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.course_id=?", [id]).catch(() => {});
                await sql("DELETE FROM enrollments WHERE course_id=?", [id]).catch(() => {});
                d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: a });
            }
        }
        if (![200, 404].includes(d.status)) left.push(`course ${id}: ${d.status} ${errCode(d)} ${d.text.slice(0, 120)}`);
    }
    for (const u of [...created.users].reverse()) {
        if ((await one('SELECT purged_at p FROM users WHERE id=?', [u.id]))?.p) continue;
        await req(`/api/admin/users/${u.id}`, { method: 'DELETE', cookie: a });
        let p = await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: a, body: { confirmText: (await one('SELECT email FROM users WHERE id=?', [u.id]))?.email || u.email } });
        if (p.status === 500) p = await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: a, body: { confirmText: (await one('SELECT email FROM users WHERE id=?', [u.id]))?.email || u.email } });
        if (p.status !== 200) left.push(`user ${u.id}: purge ${p.status} ${errCode(p)} ${p.text.slice(0, 120)}`);
    }
    for (const f of created.files) { try { fs.unlinkSync(f); } catch { /* gone */ } }
    if (left.length) console.log(`CLEANUP LEFTOVERS: ${left.join(' ; ')}`);
    return left;
}

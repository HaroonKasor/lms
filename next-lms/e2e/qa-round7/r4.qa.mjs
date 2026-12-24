#!/usr/bin/env node
/*
 * QA round 7 pass 4: lesson-package concurrency after Codex P2. :3005 only, XFF 172.30.x.x, qa-r7-* fixtures purged.
 * Needs DEMO_PASSWORD and QA_PASSWORD in the environment. Run from next-lms/:
 *   node e2e/qa-round7/r4.qa.mjs [--only=S1,S2,S3,S4,S5,S6,S7,S8,LATE,DONE] [--reps=2]
 */
import './env.mjs';
import crypto from 'node:crypto';
import { req, login, errCode, one, sql, rec, saveResults, admin, mkCourse, mkRound, mkSection, enrol, mkPackage, cleanup, trackUser, RUN7, QA_PW } from './lib.mjs';

const ONLY = (process.argv.find((x) => x.startsWith('--only=')) || '').slice(7);
const REPS = Number((process.argv.find((x) => x.startsWith('--reps=')) || '--reps=2').slice(7));
const on = (k) => !ONLY || ONLY.split(',').includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ip = () => `172.30.${crypto.randomInt(1, 255)}.${crypto.randomInt(1, 255)}`;
const userIds = [];
let seq = 0;
async function user() {
    const a = await admin();
    seq += 1;
    const username = `qa-r7-${RUN7}-r4u${seq}`;
    const r = await req('/api/users', { method: 'POST', cookie: a, ip: ip(), body: { username, email: `${username}@example.test`, password: QA_PW, fullName: `คิวเอสี่ u${seq}`, role: 'LEARNER' } });
    if (r.status !== 200) throw new Error(`user ${r.status} ${errCode(r)}`);
    const u = { id: r.data.user.id, username, email: `${username}@example.test`, password: QA_PW, role: 'LEARNER' };
    trackUser(u); userIds.push(Number(u.id));
    const l = await login(username, QA_PW, { ip: ip() });
    if (!l.cookie) throw new Error(`login ${l.status}`);
    u.cookie = l.cookie; u.ip = ip();
    return u;
}
const put = (a, body) => req('/api/courses/sections', { method: 'PUT', cookie: a, ip: ip(), body });
const beacon = (u, s) => req(`/api/learning/sections/${s.id}/progress`, { method: 'POST', cookie: u.cookie, ip: u.ip, body: { watchedDelta: 0 } });
const ans = (u, p) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie: u.cookie, ip: u.ip, body: { pageId: p.quizPageId, answer: ['ข'] } });
const prog = (u, p, page = 1) => req(`/api/lesson-packages/${p.id}/progress`, { method: 'PUT', cookie: u.cookie, ip: u.ip, body: { currentPage: page } });
const call = { b: (u, x) => beacon(u, x.s), a: (u, x) => ans(u, x.p), p: (u, x, i) => prog(u, x.p, (i % x.pages) + 1) };

/** Course with one package section; learners complete the package while the section is inactive (backfill skipped by cursor). */
async function staged(a, { cert, learners = 1, complete = true, content = false }) {
    const extra = cert ? { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } : {};
    const c = await mkCourse({ extra }); const r = await mkRound(c.id, { extra }); const s = await mkSection(c.id); const p = await mkPackage(c.id, { content });
    await put(a, { id: s.id, name: 'r4', lessonPackageId: p.id });
    if (complete) await put(a, { id: s.id, name: 'r4', status: 'inactive' });
    const L = [];
    for (let i = 0; i < learners; i += 1) {
        const u = await user(); await enrol(u.cookie, c.id, r.id);
        if (complete) { const x = await ans(u, p); if (!x.data?.completed) throw new Error(`answer ${x.status} ${errCode(x)}`); }
        u.enr = Number((await one('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [u.id, c.id])).id);
        L.push(u);
    }
    if (complete) await put(a, { id: s.id, name: 'r4', status: 'active', lessonPackageId: p.id, packageCompletionBackfillAfter: Math.max(...L.map((u) => u.enr)) });
    return { c, s, p, L, pages: content ? 2 : 1 };
}
async function state(x, u) {
    const lp = await one('SELECT completed, JSON_EXTRACT(quiz_answers, "$.pendingProjection") pend FROM lesson_progress WHERE user_id=? AND package_id=?', [u.id, x.p.id]);
    const sec = await one('SELECT COUNT(*) n, MAX(status) st FROM learning_progress WHERE enrollment_id=? AND section_id=?', [u.enr, x.s.id]);
    const e = await one('SELECT status FROM enrollments WHERE id=?', [u.enr]);
    const certs = Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [u.enr])).n);
    const nt = Object.fromEntries((await sql("SELECT type, COUNT(*) n FROM notifications WHERE CAST(JSON_EXTRACT(payload_json,'$.enrollmentId') AS UNSIGNED)=? GROUP BY type", [u.enr])).map((r) => [r.type, Number(r.n)]));
    return { pkgDone: Number(lp?.completed || 0), pending: lp?.pend ? 'yes' : 'no', rows: Number(sec.n), sec: sec.st || '-', enr: e.status, certs, nt };
}
const invariant = (st, cert) => st.rows === 1 && st.sec === 'completed' && st.enr === 'completed' && st.certs === (cert ? 1 : 0) && (st.nt.COURSE_COMPLETED || 0) === 1 && (st.nt.CERTIFICATE_ISSUED || 0) === (cert ? 1 : 0);

/** Fire `plan` ([user, kind] list) at once, with a bystander /api/health probe. */
async function burst(x, plan) {
    let done = false; const by = [];
    const probe = (async () => { while (!done) { by.push((await req('/api/health', { ip: ip() })).ms); await sleep(200); } })();
    const t0 = Date.now();
    const rs = await Promise.all(plan.map(([u, k], i) => call[k](u, x, i)));
    const wall = Date.now() - t0; done = true; await probe;
    const n = (f) => rs.filter(f).length;
    const other = [...new Set(rs.filter((r) => ![200, 409].includes(r.status)).map((r) => `${r.status}:${errCode(r)}`))];
    const busy = rs.map((r, i) => [plan[i], r]).filter(([, r]) => r.status === 409);
    const badBody = busy.filter(([, r]) => !(r.data?.error?.code && typeof r.data.error.message === 'string')).length;
    const codes409 = [...new Set(busy.map(([, r]) => errCode(r)))];
    return { rs, busy, s500: n((r) => r.status >= 500), s409: busy.length, s200: n((r) => r.status === 200), other, badBody, codes409, maxMs: Math.max(...rs.map((r) => r.ms)), wall, byMax: Math.max(0, ...by), byN: by.length };
}
const summary = (b) => `500=${b.s500} 409=${b.s409}${b.codes409.length ? `(${b.codes409.join('/')})` : ''} 200=${b.s200}${b.other.length ? ` other=${b.other.join(',')}` : ''} badBody=${b.badBody} | max ${b.maxMs} ms wall ${b.wall} ms | bystander health max ${b.byMax} ms n=${b.byN}`;

async function scenario(a, id, what, { cert, learners = 1, complete = true, content = false, mix, rep }) {
    const x = await staged(a, { cert, learners, complete, content });
    const plan = x.L.flatMap((u) => mix.flatMap(([k, n]) => Array(n).fill([u, k])));
    const b = await burst(x, plan);
    const half = [];
    if (complete) for (const u of x.L) half.push(await state(x, u));
    // one retry per distinct (user, kind) that got a 409, sequential
    const retried = new Set(); const retry = [];
    for (const [[u, k]] of b.busy) { const key = `${u.id}${k}`; if (retried.has(key)) continue; retried.add(key); const y = await call[k](u, x, 0); retry.push(`${k}${y.status}${y.status !== 200 ? `:${errCode(y)}` : ''}`); }
    let pass = b.s500 === 0 && b.badBody === 0 && b.other.length === 0 && retry.every((r) => /^\w200$/.test(r));
    let note = `${summary(b)} | retries ${retry.join(',') || 'none'}`;
    if (complete) {
        const after = []; for (const u of x.L) after.push(await state(x, u));
        const ok = after.every((s) => invariant(s, cert));
        pass = pass && ok;
        note = `SQL ${ok ? 'OK' : 'BROKEN'} ${JSON.stringify(after[0])}${x.L.length > 1 ? ` (+${x.L.length - 1} learners ${after.slice(1).every((s) => invariant(s, cert)) ? 'OK' : 'BROKEN'})` : ''} | right after burst ${JSON.stringify(half[0])} | ${note}`;
    }
    rec(id, `rep${rep}`, what, { status: `500x${b.s500} 409x${b.s409}` }, pass, note);
    return { x, b };
}

async function main() {
    const a = await admin();
    for (let rep = 1; rep <= REPS; rep += 1) {
        if (on('S1')) await scenario(a, 'S1', '8 beacons + 4 answers + 3 progress, certificate on', { cert: true, mix: [['b', 8], ['a', 4], ['p', 3]], rep });
        if (on('S2')) await scenario(a, 'S2', '12 beacons + 5 answers + 3 progress, certificate on', { cert: true, mix: [['b', 12], ['a', 5], ['p', 3]], rep });
        if (on('S3')) await scenario(a, 'S3', '10 beacons + 5 answers + 5 progress, no certificate', { cert: false, mix: [['b', 10], ['a', 5], ['p', 5]], rep });
        if (on('S4')) await scenario(a, 'S4', '5 answers + 5 progress racing the first projection, certificate on', { cert: true, mix: [['a', 5], ['p', 5]], rep });
        if (on('S5')) {
            // completed package already projected: steady-state page turns
            const x = await staged(a, { cert: false, learners: 4, complete: true, content: false });
            for (const u of x.L) await beacon(u, x.s); // project now, before the burst
            const b = await burst(x, x.L.flatMap((u) => Array(7).fill([u, 'p'])));
            const after = []; for (const u of x.L) after.push(await state(x, u));
            rec('S5', `rep${rep}`, '4 learners x 7 progress PUTs at once, package completed and projected', { status: `500x${b.s500} 409x${b.s409}` }, b.s500 === 0 && b.badBody === 0 && !b.other.length && after.every((s) => invariant(s, false)), `${summary(b)} | SQL ${after.every((s) => invariant(s, false)) ? 'OK' : 'BROKEN'}`);
        }
        if (on('S6')) {
            const x = await staged(a, { cert: false, learners: 4, complete: false, content: true });
            const b = await burst(x, x.L.flatMap((u) => Array(7).fill([u, 'p'])));
            const rows = Number((await one('SELECT COUNT(*) n FROM lesson_progress WHERE package_id=?', [x.p.id])).n);
            rec('S6', `rep${rep}`, '4 learners x 7 progress PUTs at once, package NOT completed (first row insert race)', { status: `500x${b.s500} 409x${b.s409}` }, b.s500 === 0 && b.badBody === 0 && !b.other.length && rows === 4, `${summary(b)} | lesson_progress rows ${rows}/4`);
        }
        if (on('S7')) await scenario(a, 'S7', '40 calls on one enrolment: 14 beacons + 14 answers + 12 progress, certificate on', { cert: true, mix: [['b', 14], ['a', 14], ['p', 12]], rep });
        if (on('S8')) await scenario(a, 'S8', '5 learners in one course, each 6 beacons + 6 answers + 6 progress at once (90 calls), certificate on', { cert: true, learners: 5, mix: [['b', 6], ['a', 6], ['p', 6]], rep });
    }
    if (on('HALF')) {
        // first completion happens inside the burst: look for "package completed, section/course not" after 409s
        for (let rep = 1; rep <= REPS; rep += 1) {
            const x = await staged(a, { cert: true, complete: false });
            const u = x.L[0];
            const b = await burst(x, [...Array(6).fill([u, 'a']), ...Array(10).fill([u, 'b']), ...Array(6).fill([u, 'p'])]);
            const s0 = await state(x, u);
            await sleep(5000);
            const s1 = await state(x, u);
            const g = await req(`/api/lesson-packages/${x.p.id}`, { cookie: u.cookie, ip: u.ip });
            const s2 = await state(x, u);
            let s3 = s2; let healer = 'not needed';
            if (!invariant(s2, true)) { const y = await beacon(u, x.s); healer = `beacon ${y.status} ${errCode(y) || ''}`; s3 = await state(x, u); }
            const half = s0.pkgDone === 1 && !invariant(s0, true);
            rec('HALF', `rep${rep}`, 'first completion inside a 22-call burst (6 answers, 10 beacons, 6 progress), certificate on', { status: `500x${b.s500} 409x${b.s409}` },
                b.s500 === 0 && !b.other.length && invariant(s3, true),
                `half-state right after burst: ${half ? 'YES' : 'no'} ${JSON.stringify(s0)} | after 5 s idle ${invariant(s1, true) ? 'OK' : JSON.stringify(s1)} | after GET package (${g.status}) ${invariant(s2, true) ? 'OK' : JSON.stringify(s2)} | healer: ${healer} -> ${invariant(s3, true) ? 'OK' : JSON.stringify(s3)} | ${summary(b)}`);
        }
    }
    if (on('LATE')) {
        const c = await mkCourse(); const r = await mkRound(c.id); const s = await mkSection(c.id); const p = await mkPackage(c.id);
        await put(a, { id: s.id, name: 'late', lessonPackageId: p.id });
        const u = await user(); await enrol(u.cookie, c.id, r.id);
        u.enr = Number((await one('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [u.id, c.id])).id);
        const b0 = await beacon(u, s); const ax = await ans(u, p);
        const st = await state({ s, p }, u);
        rec('LATE', 'join-after-bind', 'enrol after bind: beacon before answering, then answer', ax, b0.status === 409 && errCode(b0) === 'SECTION_COMPLETES_BY_PACKAGE' && ax.status === 200 && st.sec === 'completed' && st.enr === 'completed', `beacon ${b0.status} ${errCode(b0)}; answer ${ax.status} ${ax.ms} ms course=${JSON.stringify(ax.data?.course)?.slice(0, 80)}; ${JSON.stringify(st)}`);
    }
    if (on('DONE')) {
        // completed + projected package: sequential timings (no completion work expected) vs. the first completing call
        const x = await staged(a, { cert: false, complete: false, content: false });
        const u = x.L[0];
        await prog(u, x.p, 1);
        const first = await ans(u, x.p);
        const t = { completingAnswer: first.ms };
        const ms = { a: [], p: [] };
        for (let i = 0; i < 5; i += 1) { ms.a.push((await ans(u, x.p)).ms); ms.p.push((await prog(u, x.p, (i % 2) + 1)).ms); }
        const pv = await prog(u, x.p, 1);
        const st = await state(x, u);
        rec('DONE', 'no-extra-work', 'answers/page turns after completion: timing and response', pv, pv.status === 200 && !/pendingProjection|revision/.test(pv.text) && st.pending === 'no',
            `completing answer ${t.completingAnswer} ms (course ${JSON.stringify(first.data?.course)?.slice(0, 60)}); later answers ${ms.a.join('/')} ms; later page turns ${ms.p.join('/')} ms; later course field ${JSON.stringify(pv.data?.course)}; marker left: ${st.pending}; ${JSON.stringify(st)}`);
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
if (userIds.length) {
    const ph = userIds.map(() => '?').join(',');
    await sql(`DELETE nr FROM notification_recipients nr JOIN notifications n ON n.id=nr.notification_id WHERE n.created_by IN (${ph})`, userIds).catch((e) => console.log(e.message));
    await sql(`DELETE FROM notifications WHERE created_by IN (${ph})`, userIds).catch((e) => console.log(e.message));
}
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults(`r4-${ONLY.replace(/,/g, '') || 'all'}`);
if (failed) process.exitCode = 1;

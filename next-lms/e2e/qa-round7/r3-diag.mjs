#!/usr/bin/env node
/* QA round 7 pass 3: diagnose 500s under parallel package answer/progress + beacons. :3005 only, qa-r7-* fixtures, purged. */
import './env.mjs';
import { req, errCode, one, sql, admin, mkUser, mkCourse, mkRound, mkSection, enrol, mkPackage, cleanup, rec, saveResults } from './lib.mjs';

const put = (cookie, body) => req('/api/courses/sections', { method: 'PUT', cookie, body });
const beacon = (cookie, sectionId) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body: { watchedDelta: 0 } });
const ans = (cookie, p) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie, body: { pageId: p.quizPageId, answer: ['ข'] } });
const prog = (cookie, p) => req(`/api/lesson-packages/${p.id}/progress`, { method: 'PUT', cookie, body: { currentPage: 1 } });
const users = [];

async function staged(a, cert) {
    const extra = cert ? { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } : {};
    const c = await mkCourse({ extra }); const r = await mkRound(c.id, { extra }); const s = await mkSection(c.id); const p = await mkPackage(c.id);
    await put(a, { id: s.id, name: 'race', lessonPackageId: p.id });
    await put(a, { id: s.id, name: 'race', status: 'inactive' });
    const L = await mkUser('LEARNER', 'r3d'); users.push(Number(L.id));
    await enrol(L.cookie, c.id, r.id);
    await ans(L.cookie, p);
    const e = await one('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [L.id, c.id]);
    await put(a, { id: s.id, name: 'race', status: 'active', lessonPackageId: p.id, packageCompletionBackfillAfter: Number(e.id) });
    return { c, s, p, L, e };
}

const a = await admin();
const show = (label, calls, rs) => {
    const line = rs.map((x, i) => `${calls[i]}${x.status}@${x.ms}`).join(' ');
    const bad = rs.filter((x) => x.status >= 500).map((x) => x.text.slice(0, 160));
    console.log(`${label}: ${line}`);
    if (bad.length) console.log(`  500 body: ${bad[0]}`);
    return rs.filter((x) => x.status >= 500).length;
};
try {
    // A: sequential baseline on a completed package (self-heal path on every call)
    let S = await staged(a, false);
    const seq = [];
    for (const f of [() => ans(S.L.cookie, S.p), () => prog(S.L.cookie, S.p), () => beacon(S.L.cookie, S.s.id), () => ans(S.L.cookie, S.p)]) { const x = await f(); seq.push(`${x.status}@${x.ms}`); }
    console.log(`A sequential a,p,b,a: ${seq.join(' ')}`);
    rec('diag', 'A-seq', 'sequential answer/progress/beacon after completion', { status: seq.join(' ') }, seq.every((x) => x.startsWith('200')));

    // B: 5 answers + 5 progress, no beacons, after the course is already complete
    let calls = [...Array(5).fill('a'), ...Array(5).fill('p')];
    let rs = await Promise.all(calls.map((k) => (k === 'a' ? ans(S.L.cookie, S.p) : prog(S.L.cookie, S.p))));
    let n = show('B 5a+5p on completed', calls, rs);
    rec('diag', 'B-10-pkg-completed', '5 answers + 5 progress in parallel, course already completed', { status: rs.map((x) => x.status).join(',') }, n === 0, `${n} x 500; max ${Math.max(...rs.map((x) => x.ms))} ms`);

    // C: fresh staged, only 10 package calls (no beacons) racing the first projection
    S = await staged(a, true);
    rs = await Promise.all(calls.map((k) => (k === 'a' ? ans(S.L.cookie, S.p) : prog(S.L.cookie, S.p))));
    n = show('C 5a+5p racing projection (cert)', calls, rs);
    let certs = Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [S.e.id])).n);
    let st = (await one('SELECT status FROM enrollments WHERE id=?', [S.e.id])).status;
    rec('diag', 'C-10-pkg-race', '5 answers + 5 progress racing the first projection, certificate on', { status: rs.map((x) => x.status).join(',') }, n === 0 && certs === 1 && st === 'completed', `${n} x 500; certificates ${certs}; enrolment ${st}; max ${Math.max(...rs.map((x) => x.ms))} ms`);

    // D: fresh staged, 10 beacons + 10 package calls; then capture InnoDB deadlock info
    S = await staged(a, false);
    calls = [...Array(10).fill('b'), ...Array(5).fill('a'), ...Array(5).fill('p')];
    const t0 = Date.now();
    rs = await Promise.all(calls.map((k) => (k === 'b' ? beacon(S.L.cookie, S.s.id) : k === 'a' ? ans(S.L.cookie, S.p) : prog(S.L.cookie, S.p))));
    n = show('D 10b+5a+5p (nocert)', calls, rs);
    const st2 = (await one('SELECT status FROM enrollments WHERE id=?', [S.e.id])).status;
    // retry every 500 once
    const retry = [];
    for (let i = 0; i < rs.length; i += 1) if (rs[i].status >= 500) { const k = calls[i]; const y = await (k === 'a' ? ans(S.L.cookie, S.p) : k === 'p' ? prog(S.L.cookie, S.p) : beacon(S.L.cookie, S.s.id)); retry.push(`${k}${y.status}`); }
    rec('diag', 'D-20-mixed', '10 beacons + 5 answers + 5 progress, no certificate', { status: rs.map((x) => x.status).join(',') }, n === 0, `${n} x 500 in ${Date.now() - t0} ms; enrolment ${st2}; retries ${retry.join(',') || 'none'}`);
    const inno = await one('SHOW ENGINE INNODB STATUS').catch((e) => ({ Status: `n/a ${e.message}` }));
    const m = String(inno?.Status || '').match(/LATEST DETECTED DEADLOCK[\s\S]*?(?=\n-{5,}\nTRANSACTIONS)/);
    console.log(m ? m[0].slice(0, 3000) : 'no deadlock section');
} catch (e) {
    console.log(`ERROR ${e.stack || e.message}`);
}
if (users.length) {
    const ph = users.map(() => '?').join(',');
    await sql(`DELETE nr FROM notification_recipients nr JOIN notifications n ON n.id=nr.notification_id WHERE n.created_by IN (${ph})`, users).catch((e) => console.log(e.message));
    await sql(`DELETE FROM notifications WHERE created_by IN (${ph})`, users).catch((e) => console.log(e.message));
}
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r3-diag');

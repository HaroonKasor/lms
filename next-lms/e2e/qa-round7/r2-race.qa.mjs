#!/usr/bin/env node
/*
 * QA round 7 re-check: (1) parallel self-heal beacons with and without a
 * certificate on the course, (2) parallel enrolments into one round,
 * (3) the 100-learner backfill cap. Run from next-lms/:
 *   node e2e/qa-round7/r2-race.qa.mjs [--no-cap]
 */
import './env.mjs';
import {
    req, errCode, one, rec, saveResults, admin, mkUser, mkCourse, mkRound, mkSection, enrol, mkPackage, cleanup,
} from './lib.mjs';

const G = (g) => (id, what, r, pass, note = '') => rec(g, id, what, r, pass, note);
const put = (cookie, body) => req('/api/courses/sections', { method: 'PUT', cookie, body });
const beacon = (cookie, sectionId) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body: { watchedDelta: 0 } });
const ans = (cookie, p) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie, body: { pageId: p.quizPageId, answer: ['ข'] } });
const enrRow = (userId, courseId) => one('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1', [userId, courseId]);

/** Course with one section bound to a package the learner completed while the section was inactive; backfill skipped by cursor. */
async function staged(a, cert) {
    const extra = cert ? { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } : {};
    const c = await mkCourse({ extra });
    const r = await mkRound(c.id, { extra });
    const s = await mkSection(c.id);
    const p = await mkPackage(c.id);
    await put(a, { id: s.id, name: 'race', lessonPackageId: p.id });
    await put(a, { id: s.id, name: 'race', status: 'inactive' });
    const L = await mkUser('LEARNER', 'race');
    await enrol(L.cookie, c.id, r.id);
    await ans(L.cookie, p);
    const e = await enrRow(L.id, c.id);
    await put(a, { id: s.id, name: 'race', status: 'active', lessonPackageId: p.id, packageCompletionBackfillAfter: Number(e.id) });
    return { c, s, p, L, e };
}

async function main() {
    const a = await admin();
    {
        const t = G('race');
        for (const [cert, n] of [[false, 6], [true, 6], [false, 2], [true, 2]]) {
            const { s, L, e, c } = await staged(a, cert);
            const rs = await Promise.all(Array.from({ length: n }, () => beacon(L.cookie, s.id)));
            const certs = await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [e.id]);
            const lp = await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [e.id, s.id]);
            const st = (await enrRow(L.id, c.id)).status;
            t(`beacons-${n}-${cert ? 'cert' : 'nocert'}`, `${n} parallel self-heal beacons, course certificate ${cert ? 'on' : 'off'}`, { status: rs.map((x) => x.status).join(',') },
                !rs.some((x) => x.status >= 500) && Number(lp.n) === 1 && Number(certs.n) === (cert ? 1 : 0) && st === 'completed',
                `codes ${rs.map((x) => errCode(x) || x.status).join(',')} certificates=${certs.n} rows=${lp.n} enrolment=${st} ms=${rs.map((x) => x.ms).join(',')}`);
        }
    }
    {
        const t = G('enrol-race');
        const c = await mkCourse();
        const r = await mkRound(c.id);
        const us = await Promise.all(Array.from({ length: 5 }, () => mkUser('LEARNER', 'er')));
        const rs = await Promise.all(us.map((u) => enrol(u.cookie, c.id, r.id)));
        const rows = await Promise.all(us.map((u) => enrRow(u.id, c.id)));
        t('parallel-enrol', '5 different learners enrol into one round in parallel', { status: rs.map((x) => x.status).join(',') }, rs.every((x) => x.status === 200 || x.status === 201) && rows.every(Boolean),
            `codes ${rs.map((x) => errCode(x) || x.status).join(',')} rows ${rows.map((x) => x?.status || 'none').join(',')} ${rs.filter((x) => x.status >= 400).map((x) => x.text.slice(0, 120)).join(' | ')}`);
    }
    if (!process.argv.includes('--no-cap')) {
        const t = G('cap');
        const c = await mkCourse();
        const r = await mkRound(c.id);
        const s = await mkSection(c.id);
        const p = await mkPackage(c.id);
        const N = 105;
        let made = 0; const fails = [];
        while (made < N) {
            const batch = await Promise.all(Array.from({ length: Math.min(5, N - made) }, () => mkUser('LEARNER', 'cap')));
            for (const u of batch) {
                let e = await enrol(u.cookie, c.id, r.id);
                if (e.status >= 400) { fails.push(`enrol ${e.status} ${errCode(e)}`); e = await enrol(u.cookie, c.id, r.id); }
                const x = await ans(u.cookie, p);
                if (!x.data?.completed) fails.push(`answer ${x.status} ${errCode(x)}`);
            }
            made += batch.length;
        }
        let tb = Date.now();
        let x = await put(a, { id: s.id, name: 'cap', lessonPackageId: p.id });
        const b1 = x.data?.packageCompletionBackfill;
        t('first-100', `bind with ${N} learners who completed the package`, x, x.status === 200 && b1?.projected === 100 && b1?.hasMore === true && !!b1?.nextAfterId, `${JSON.stringify(b1)} ${Date.now() - tb}ms; setup issues: ${fails.join(',') || 'none'}`);
        tb = Date.now();
        x = await put(a, { id: s.id, name: 'cap', lessonPackageId: p.id, packageCompletionBackfillAfter: b1?.nextAfterId });
        const b2 = x.data?.packageCompletionBackfill;
        t('continue', 'continuation PUT with nextAfterId', x, x.status === 200 && b2?.projected === N - 100 && b2?.hasMore === false, `${JSON.stringify(b2)} ${Date.now() - tb}ms`);
        const n = await one("SELECT COUNT(*) n FROM learning_progress WHERE section_id=? AND status='completed'", [s.id]);
        t('all', `all ${N} projected`, { status: n.n }, Number(n.n) === N);
        tb = Date.now();
        x = await put(a, { id: s.id, name: 'cap', lessonPackageId: p.id });
        t('rebind', 'rebinding again', x, x.status === 200 && x.data?.packageCompletionBackfill?.projected === 0, `${JSON.stringify(x.data?.packageCompletionBackfill)} ${Date.now() - tb}ms`);
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r2-race');
if (failed) process.exitCode = 1;

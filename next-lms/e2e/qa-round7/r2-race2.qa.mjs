#!/usr/bin/env node
/*
 * QA round 7 re-check: is the 500 on concurrent completion specific to the
 * package self-heal, or does a plain document section on a certificate course
 * show it too (pre-existing)? Two parallel beacons that both complete the last
 * section. Run from next-lms/:  node e2e/qa-round7/r2-race2.qa.mjs
 */
import './env.mjs';
import { req, errCode, one, rec, saveResults, mkUser, mkCourse, mkRound, mkSection, enrol, cleanup } from './lib.mjs';

const beacon = (cookie, sectionId, watchedDelta) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body: { watchedDelta } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const extra = { certificate: 'issue', autoApproveCertificate: true, allowPrint: true };
    const runs = [];
    for (let k = 0; k < 2; k += 1) {
        const c = await mkCourse({ extra });
        const r = await mkRound(c.id, { extra });
        const s = await mkSection(c.id);
        const L = await mkUser('LEARNER', 'plain');
        await enrol(L.cookie, c.id, r.id);
        await beacon(L.cookie, s.id, 0);
        runs.push({ c, s, L });
    }
    await sleep(33_000);
    for (const [i, { c, s, L }] of runs.entries()) {
        const rs = await Promise.all([beacon(L.cookie, s.id, 32), beacon(L.cookie, s.id, 32)]);
        const e = await one('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=?', [L.id, c.id]);
        const certs = await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [e.id]);
        rec('plain-race', `run${i + 1}`, '2 parallel beacons completing a plain document section on a certificate course', { status: rs.map((x) => x.status).join(',') },
            !rs.some((x) => x.status >= 500) && Number(certs.n) === 1, `codes ${rs.map((x) => errCode(x) || x.status).join(',')} certificates=${certs.n} enrolment=${e.status}`);
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r2-race2');
if (failed) process.exitCode = 1;

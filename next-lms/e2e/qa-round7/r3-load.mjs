#!/usr/bin/env node
/* QA round 7 pass 3: bystander latency while one learner sends package progress/answers on an already completed package. */
import './env.mjs';
import crypto from 'node:crypto';
import { req, one, sql, admin, mkUser, mkCourse, mkRound, mkSection, enrol, mkPackage, cleanup, rec, saveResults } from './lib.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ip = () => `172.31.${crypto.randomInt(1, 255)}.${crypto.randomInt(1, 255)}`;
const users = [];
const UNCOMPLETED = process.argv.includes('--uncompleted');
const a = await admin();
try {
    const c = await mkCourse(); const r = await mkRound(c.id); const s = await mkSection(c.id); const p = await mkPackage(c.id, { content: true });
    await req('/api/courses/sections', { method: 'PUT', cookie: a, body: { id: s.id, name: 'load', lessonPackageId: p.id } });
    const L = []; for (let i = 0; i < 4; i += 1) { const u = await mkUser('LEARNER', 'r3l'); users.push(Number(u.id)); L.push(u); await enrol(u.cookie, c.id, r.id); if (!UNCOMPLETED) await req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie: u.cookie, body: { pageId: p.quizPageId, answer: ['ข'] } }); }
    const base = []; for (let i = 0; i < 8; i += 1) { base.push((await req('/api/health', { ip: ip() })).ms); await sleep(100); }
    let done = false; const by = [];
    const probe = (async () => { while (!done) { by.push((await req('/api/health', { ip: ip() })).ms); await sleep(200); } })();
    const t0 = Date.now();
    // 4 learners x 7 page turns at once (each learner stays under 30/min), already completed: steady-state self-heal path
    const rs = await Promise.all(L.flatMap((u) => Array.from({ length: 7 }, (_, i) => req(`/api/lesson-packages/${p.id}/progress`, { method: 'PUT', cookie: u.cookie, body: { currentPage: (i % 2) + 1 } }))));
    const wall = Date.now() - t0; done = true; await probe;
    const codes = {}; for (const x of rs) codes[x.status] = (codes[x.status] || 0) + 1;
    const sorted = [...by].sort((x, y) => x - y);
    rec('load', UNCOMPLETED ? 'control-28-progress-uncompleted' : 'steady-28-progress', `4 learners x 7 progress PUTs at once on a ${UNCOMPLETED ? 'NOT completed (control: no self-heal call)' : 'completed'} package`, { status: JSON.stringify(codes) }, !codes[500] && Math.max(...by) < 2000,
        `bystander /api/health baseline max ${Math.max(...base)} ms; during burst p50 ${sorted[Math.floor(sorted.length / 2)]} ms, max ${Math.max(...by)} ms (n=${by.length}); burst wall ${wall} ms; request max ${Math.max(...rs.map((x) => x.ms))} ms`);
} catch (e) { console.log(`ERROR ${e.stack || e.message}`); }
if (users.length) {
    const ph = users.map(() => '?').join(',');
    await sql(`DELETE nr FROM notification_recipients nr JOIN notifications n ON n.id=nr.notification_id WHERE n.created_by IN (${ph})`, users).catch((e) => console.log(e.message));
    await sql(`DELETE FROM notifications WHERE created_by IN (${ph})`, users).catch((e) => console.log(e.message));
}
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r3-load');

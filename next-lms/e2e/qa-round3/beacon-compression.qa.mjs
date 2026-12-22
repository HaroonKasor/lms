/*
 * QA round 3: how fast can legacy section beacons credit time? One beacon every 3 s for ~45 s
 * (within the 20/min limit), fresh learner on course 53 (known duration 1344 s).
 * Run from next-lms/: node e2e/qa-round3/beacon-compression.qa.mjs
 */
import { check, note, summary, req, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { makeLearner, enrol } from '../qa-round2/fixtures.mjs';
const L = await makeLearner('compress');
await enrol(L.cookie, 53, 53);
const b = (body) => req('/api/learning/sections/53/progress', { method: 'POST', cookie: L.cookie, body });
const first = await b({ watchedDelta: 20, positionSec: 20 });
const t0 = Date.now(); const w0 = first.data?.section?.watchedSeconds ?? 0; const codes = [];
for (let i = 0; i < 15; i += 1) { await sleep(3000); const r = await b({ watchedDelta: 300, positionSec: 1344 }); codes.push(r.status); }
const wall = (Date.now() - t0) / 1000;
const row = (await withDb((c) => c.query('SELECT watched_seconds w, tracked_position_sec p FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.user_id=? AND lp.section_id=53', [L.id])))[0];
const gained = row.w - w0;
note('beacon every 3 s', `wall=${wall.toFixed(1)} s credited=${gained} s ratio=${(gained / wall).toFixed(2)} position=${row.p} codes=${[...new Set(codes)]}`);
check('credited time stays near wall clock (<= 1.5x)', gained <= wall * 1.5, `ratio=${(gained / wall).toFixed(2)}`);
check('position cannot run ahead of credited time (NO_SKIP-like)', row.p <= row.w + 30, `position=${row.p} watched=${row.w}`);
console.log(`user ${L.id}:${L.username}`);
process.exit(summary() ? 1 : 0);

// QA round 8 / B2: CPU cost of unknown-name logins (each pays one bcrypt) vs /api/health.
import { req, rec, saveResults, login, RUN, pct } from './lib.mjs';
const base = [];
for (let i = 0; i < 5; i += 1) base.push((await req('/api/health')).ms);
const N = Number(process.argv[2] || 40);
const t0 = performance.now();
const burst = Promise.all(Array.from({ length: N }, (_, i) => login(`qa-r8-${RUN}-dos${Date.now()}-${i}`, 'Wrong-pass-123')));
const during = [];
for (let i = 0; i < 6; i += 1) { await new Promise((ok) => setTimeout(ok, 150)); during.push((await req('/api/health')).ms); }
const rs = await burst;
const wall = performance.now() - t0;
const st = rs.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
rec('B2-01', `${N} concurrent unknown-name logins (distinct names, distinct XFF)`, Math.round(Math.max(...during)), Math.max(...during) < 1000,
  `statuses=${JSON.stringify(st)} burst wall=${Math.round(wall)}ms login p50=${Math.round(pct(rs.map((r) => r.ms), 0.5))}ms; health baseline=${base.map(Math.round).join(',')} during=${during.map(Math.round).join(',')}`);
saveResults('b2-dos');

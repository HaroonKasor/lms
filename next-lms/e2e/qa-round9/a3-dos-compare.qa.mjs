// QA round 9 / A3: event-loop stall by burst type (40 concurrent each): login 400 path, login unknown name, DB read.
import { req, rec, saveResults, login, RUN } from './lib.mjs';
async function probe(label, mk) {
  const burst = Promise.all(Array.from({ length: 40 }, (_, i) => mk(i)));
  const ms = [];
  for (let i = 0; i < 8; i += 1) { await new Promise((ok) => setTimeout(ok, 120)); ms.push(Math.round((await req('/api/auth/me')).ms)); }
  const rs = await burst;
  const st = rs.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
  return `${label}: max ${Math.max(...ms)}ms [${ms.join(',')}] statuses ${JSON.stringify(st)}`;
}
const a = await probe('login-400 (no DB, no bcrypt)', () => req('/api/auth/login', { method: 'POST', body: { username: 'x' } }));
await new Promise((ok) => setTimeout(ok, 1500));
const b = await probe('GET /api/catalog/courses (DB)', () => req('/api/catalog/courses'));
await new Promise((ok) => setTimeout(ok, 1500));
const c = await probe('login unknown name (DB + 1 bcrypt)', (i) => login(`qa-r9-${RUN}-cmp${Date.now()}-${i}`, 'Wrong-pass-123'));
rec('A3-01', 'stall by burst type', 0, true, `${a} || ${b} || ${c}`);
saveResults('a3-dos-compare');

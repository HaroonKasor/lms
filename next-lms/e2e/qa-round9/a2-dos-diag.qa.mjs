// QA round 9 / A2: where does /api/health time go during a 40-login burst (event loop vs DB pool)?
import { req, rec, saveResults, login, RUN } from './lib.mjs';
const N = Number(process.argv[2] || 40);
const burst = Promise.all(Array.from({ length: N }, (_, i) => login(`qa-r9-${RUN}-diag${Date.now()}-${i}`, 'Wrong-pass-123')));
const out = [];
for (let i = 0; i < 8; i += 1) {
  await new Promise((ok) => setTimeout(ok, 120));
  const [h, m] = await Promise.all([req('/api/health'), req('/api/auth/me')]);
  out.push(`health ${Math.round(h.ms)}ms(db ${h.data?.checks?.database?.latencyMs} total ${h.data?.totalLatencyMs}) me-401 ${Math.round(m.ms)}ms`);
}
const rs = await burst;
rec('A2-01', `${N}-login burst: health vs no-DB 401 route`, rs.length, true, out.join(' | '));
saveResults('a2-dos-diag');

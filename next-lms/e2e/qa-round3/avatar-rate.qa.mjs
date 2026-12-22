/*
 * QA round 3: /api/me/avatar under repeated valid uploads (rate limit 10 / 10 min, no 500s).
 * Run from next-lms/: node e2e/qa-round3/avatar-rate.qa.mjs   (creates one qa-r2-* learner + avatar files)
 */
import { BASE, check, summary } from '../qa-round2/lib.mjs';
import { makeLearner } from '../qa-round2/fixtures.mjs';
const L = await makeLearner('avatar');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000503027fa1b1d40000000049454e44ae426082', 'hex');
const out = [];
for (let i = 0; i < 12; i += 1) {
  const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'a.png');
  const r = await fetch(`${BASE}/api/me/avatar`, { method: 'POST', headers: { cookie: L.cookie }, body: fd });
  const t = await r.text(); out.push(`${r.status}${r.status >= 500 ? `:${t.slice(0, 60)}` : ''}`);
}
check('no 5xx on valid avatar uploads', !out.some((s) => s.startsWith('5')), out.join(','));
check('11th upload within 10 min -> 429', out[10]?.startsWith('429'), out.join(','));
process.exit(summary() ? 1 : 0);

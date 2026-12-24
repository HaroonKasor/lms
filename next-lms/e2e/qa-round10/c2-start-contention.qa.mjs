// QA round 10 / C2: different learners starting the same bank-drawn quiz at once.
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, TAG, state, saveState, pct } from './lib.mjs';
const admin = await mkUserLoggedIn('c2adm', { roles: ['ADMIN'] });
const courseId = await mkCourse({ extra: { has_certificate: 0 } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r10 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);
async function bankOf(n) {
  const b = Number((await sql("INSERT INTO question_banks (organization_id, title, status, created_by, updated_at) VALUES (8, ?, 'active', ?, NOW())", [`${TAG} คลัง ${n}`, admin.id])).insertId);
  state.banks = [...(state.banks || []), b]; saveState();
  const cat = Number((await sql('INSERT INTO question_bank_categories (bank_id, name, updated_at) VALUES (?, ?, NOW())', [b, 'qa-r10'])).insertId);
  const rows = []; const vals = [];
  for (let i = 0; i < n; i += 1) { rows.push("(?, ?, 'single_choice', 'easy', ?, ?, ?, 1, 'active', 1, ?, NOW())"); vals.push(b, cat, `ข้อ ${i}`, JSON.stringify([{ id: 'a', text: 'ก' }, { id: 'b', text: 'ข' }]), JSON.stringify({ correct: ['b'] }), admin.id); }
  await sql(`INSERT INTO bank_questions (bank_id, category_id, type, difficulty, stem, options, answer_key, points, status, version, created_by, updated_at) VALUES ${rows.join(',')}`, vals);
  return b;
}
async function scenario(id, bankSize, draw, learners) {
  const b = await bankOf(bankSize);
  const qid = Number((await sql("INSERT INTO quizzes (course_id, section_id, title, passing_score, status, review_mode, shuffle_options, shuffle_questions) VALUES (?, ?, ?, 60, 'published', 'score', 1, 1)", [courseId, sectionId, `${TAG} c2-${id}`])).insertId);
  await sql('INSERT INTO quiz_draw_rules (quiz_id, bank_id, count, order_no) VALUES (?, ?, ?, 1)', [qid, b, draw]);
  const ls = [];
  for (let i = 0; i < learners; i += 1) { const L = await mkUserLoggedIn(`c2${id}${i}`); await enrol(L.id, courseId); ls.push(L); }
  const rs = await Promise.all(ls.map((L) => req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: L.cookie, body: {} })));
  const st = rs.reduce((m, r) => { const k = `${r.status}${r.data?.error?.code ? ':' + r.data.error.code : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
  const ms = rs.map((r) => r.ms);
  rec(id, `${learners} learners start at once: draw ${draw} of ${bankSize}`, Math.round(Math.max(...ms)), rs.every((r) => r.status === 201) && Math.max(...ms) < 5000, `${JSON.stringify(st)} p50=${Math.round(pct(ms, 0.5))}ms max=${Math.round(Math.max(...ms))}ms sample=${rs.find((r) => r.status !== 201)?.text?.slice(0, 140) || ''}`);
}
await scenario('C2-01', 30, 20, 10);
await scenario('C2-02', 30, 20, 30);
await scenario('C2-03', 200, 50, 10);
saveResults('c2-start-contention');

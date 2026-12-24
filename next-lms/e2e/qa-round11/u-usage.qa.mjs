/*
 * QA round 11 / U: usageCount is computed from quiz_attempt_questions. After parallel starts,
 * admin list + detail must equal SQL COUNT(*) per bank question; bank scope unchanged;
 * page / pageSize abuse is refused.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, TAG, state, saveState, ex } from './lib.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const admin = await mkUserLoggedIn('uadm', { roles: ['ADMIN'] });
const owner = await mkUserLoggedIn('uown', { roles: ['INSTRUCTOR'] });
const other = await mkUserLoggedIn('uoth', { roles: ['INSTRUCTOR'] });
const learner = await mkUserLoggedIn('ulrn');
const courseId = await mkCourse({ extra: { has_certificate: 0 } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r11 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);
const b = Number((await sql("INSERT INTO question_banks (organization_id, title, status, created_by, updated_at) VALUES (8, ?, 'active', ?, NOW())", [`${TAG} คลัง usage`, owner.id])).insertId);
state.banks = [...(state.banks || []), b]; saveState();
const cat = Number((await sql('INSERT INTO question_bank_categories (bank_id, name, updated_at) VALUES (?, ?, NOW())', [b, 'qa-r11'])).insertId);
const rows = []; const vals = [];
for (let i = 0; i < 12; i += 1) { rows.push("(?, ?, 'single_choice', 'easy', ?, ?, ?, 1, 'active', 1, ?, NOW())"); vals.push(b, cat, `ข้อ ${i}`, JSON.stringify([{ id: 'a', text: 'ก' }, { id: 'b', text: 'ข' }]), JSON.stringify({ correct: ['b'] }), owner.id); }
await sql(`INSERT INTO bank_questions (bank_id, category_id, type, difficulty, stem, options, answer_key, points, status, version, created_by, updated_at) VALUES ${rows.join(',')}`, vals);
const qid = Number((await sql("INSERT INTO quizzes (course_id, section_id, title, passing_score, status, review_mode, shuffle_options, shuffle_questions) VALUES (?, ?, ?, 60, 'published', 'score', 1, 1)", [courseId, sectionId, `${TAG} usage`])).insertId);
await sql('INSERT INTO quiz_draw_rules (quiz_id, bank_id, count, order_no) VALUES (?, ?, 5, 1)', [qid, b]);
const ls = [];
for (let i = 0; i < 15; i++) { const L = await mkUserLoggedIn(`ul${i}`); await enrol(L.id, courseId); ls.push(L); }
const st = await Promise.all(ls.map((L) => req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: L.cookie, body: {} })));
rec('U-01', '15 parallel starts on the bank quiz', JSON.stringify(tally(st)), st.every((r) => r.status === 201), `${JSON.stringify(tally(st))} max=${Math.round(Math.max(...st.map((r) => r.ms)))}ms`);
const truth = new Map((await sql('SELECT bq.id, (SELECT COUNT(*) FROM quiz_attempt_questions q WHERE q.bank_question_id=bq.id) n FROM bank_questions bq WHERE bq.bank_id=?', [b])).map((x) => [Number(x.id), Number(x.n)]));
const total = [...truth.values()].reduce((a, c) => a + c, 0);
const P = `/api/admin/question-bank/banks/${b}/questions`;
let r = await req(`${P}?pageSize=100`, { cookie: admin.cookie });
const listMap = new Map((r.data?.items || []).map((x) => [Number(x.id), Number(x.usageCount)]));
const diff = [...truth].filter(([id, n]) => listMap.get(id) !== n);
rec('U-02', 'admin list usageCount = SQL COUNT(*) per bank question', `diff=${diff.length}`, r.status === 200 && listMap.size === 12 && diff.length === 0 && total === 15 * 5, `status=${r.status} items=${listMap.size} sqlTotal=${total} sample=${JSON.stringify([...truth].slice(0, 4))} diff=${JSON.stringify(diff.slice(0, 3))}`);
// paged: 3 pages of 5
const paged = new Map();
for (const p of [1, 2, 3]) { const x = await req(`${P}?pageSize=5&page=${p}`, { cookie: admin.cookie }); (x.data?.items || []).forEach((it) => paged.set(Number(it.id), Number(it.usageCount))); }
rec('U-03', 'paged list (5 per page) gives the same counts', `n=${paged.size}`, paged.size === 12 && [...truth].every(([id, n]) => paged.get(id) === n), `n=${paged.size}`);
let detailBad = 0; const detailNotes = [];
for (const [id, n] of truth) { const d = await req(`/api/admin/question-bank/questions/${id}`, { cookie: admin.cookie }); const u = Number((d.data?.question ?? d.data)?.usageCount); if (d.status !== 200 || u !== n) { detailBad++; detailNotes.push(`${id}:${d.status}:${u}!=${n}`); } }
rec('U-04', 'admin detail usageCount = SQL for all 12 questions', `bad=${detailBad}`, detailBad === 0, detailNotes.slice(0, 3).join(' '));
r = await req(`${P}?pageSize=100`, { cookie: owner.cookie });
rec('U-05', 'owning instructor reads the list (same counts)', r, r.status === 200 && (r.data?.items || []).every((x) => truth.get(Number(x.id)) === Number(x.usageCount)), `${r.status} items=${(r.data?.items || []).length}`);
const anyQ = [...truth.keys()][0];
for (const [id, who, path] of [['U-06', other, P], ['U-07', other, `/api/admin/question-bank/questions/${anyQ}`], ['U-08', learner, P], ['U-09', learner, `/api/admin/question-bank/questions/${anyQ}`], ['U-10', null, P]]) {
    r = await req(path, { cookie: who?.cookie });
    rec(id, `${who === other ? 'non-owner instructor' : who ? 'learner' : 'anonymous'} GET ${path.includes('/questions/') && !path.endsWith('questions') ? 'detail' : 'list'}`, r, [401, 403, 404].includes(r.status) && !/usageCount|answerKey|answer_key/.test(r.text), `${r.status} ${code(r) || ''} ${ex(r, 90)}`);
}
for (const [i, qs] of ['pageSize=100000', 'pageSize=-1', 'pageSize=abc', 'pageSize=1.5', 'pageSize=0', 'pageSize=101', 'pageSize=1e2', 'page=0', 'page=10001', 'page=-5', 'page=abc', 'pageSize=%20', 'pageSize=100&pageSize=100000'].entries()) {
    r = await req(`${P}?${qs}`, { cookie: admin.cookie });
    const ok = r.status === 400 && code(r) === 'INVALID_PAGE' || (r.status === 200 && (r.data?.items || []).length <= 100);
    rec(`U-2${String(i).padStart(2, '0')}`, `list ?${qs}`, r, ok, `${r.status} ${code(r) || ''} items=${(r.data?.items || []).length} pageSize=${r.data?.pageSize ?? ''}`);
}
saveResults('u-usage');

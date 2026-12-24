/*
 * QA round 10 / C3: H1 re-check (many learners start the same bank quiz at once),
 * class-end submit burst, 40 parallel legacy POSTs from one learner, with a bystander
 * measuring latency during each burst and SQL checks of snapshot rows / orphans.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, TAG, state, saveState, pct, ex } from './lib.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = await mkUserLoggedIn('c3adm', { roles: ['ADMIN'] });
const bystander = await mkUserLoggedIn('c3by');
const courseId = await mkCourse({ extra: { has_certificate: 0 } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r10 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);

/** Runs `burst()` while a bystander (another learner, other IP) keeps calling cheap DB-backed endpoints. */
async function withBystander(burst) {
    let stop = false; const lat = [];
    const loop = (async () => {
        await sleep(50);
        while (!stop) {
            for (const p of ['/api/auth/me', '/api/catalog/courses', '/api/users/profile']) {
                const r = await req(p, { cookie: bystander.cookie, xff: '203.0.113.190' });
                lat.push({ p, ms: r.ms, s: r.status });
                if (stop) break;
            }
        }
    })();
    const t0 = performance.now();
    const out = await burst();
    const wall = performance.now() - t0;
    stop = true; await loop;
    const ms = lat.map((x) => x.ms);
    const bad = lat.filter((x) => x.s >= 500).length;
    return { out, wall, by: { n: lat.length, max: Math.round(Math.max(0, ...ms)), p50: Math.round(pct(ms, 0.5) || 0), bad, slowest: lat.sort((a, b) => b.ms - a.ms)[0] } };
}

async function bankOf(n) {
    const b = Number((await sql("INSERT INTO question_banks (organization_id, title, status, created_by, updated_at) VALUES (8, ?, 'active', ?, NOW())", [`${TAG} คลัง ${n}`, admin.id])).insertId);
    state.banks = [...(state.banks || []), b]; saveState();
    const cat = Number((await sql('INSERT INTO question_bank_categories (bank_id, name, updated_at) VALUES (?, ?, NOW())', [b, 'qa-r10'])).insertId);
    const rows = []; const vals = [];
    for (let i = 0; i < n; i += 1) { rows.push("(?, ?, 'single_choice', 'easy', ?, ?, ?, 1, 'active', 1, ?, NOW())"); vals.push(b, cat, `ข้อ ${i}`, JSON.stringify([{ id: 'a', text: 'ก' }, { id: 'b', text: 'ข' }]), JSON.stringify({ correct: ['b'] }), admin.id); }
    await sql(`INSERT INTO bank_questions (bank_id, category_id, type, difficulty, stem, options, answer_key, points, status, version, created_by, updated_at) VALUES ${rows.join(',')}`, vals);
    return b;
}

const classes = {};
async function scenario(id, bankSize, draw, learners) {
    const b = await bankOf(bankSize);
    const qid = Number((await sql("INSERT INTO quizzes (course_id, section_id, title, passing_score, status, review_mode, shuffle_options, shuffle_questions) VALUES (?, ?, ?, 60, 'published', 'score', 1, 1)", [courseId, sectionId, `${TAG} c3-${id}`])).insertId);
    await sql('INSERT INTO quiz_draw_rules (quiz_id, bank_id, count, order_no) VALUES (?, ?, ?, 1)', [qid, b, draw]);
    const ls = [];
    for (let i = 0; i < learners; i += 1) { const L = await mkUserLoggedIn(`c3${id}${i}`); L.eid = await enrol(L.id, courseId); ls.push(L); }
    const { out: rs, wall, by } = await withBystander(() => Promise.all(ls.map((L) => req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: L.cookie, body: {} }))));
    rs.forEach((r, i) => { ls[i].att = r.data?.attempt; });
    const ms = rs.map((r) => r.ms);
    rec(id, `${learners} learners start at once: draw ${draw} of ${bankSize}`, JSON.stringify(tally(rs)), rs.every((r) => r.status === 201) && Math.max(...ms) < 5000 && by.max < 1500 && by.bad === 0,
        `${JSON.stringify(tally(rs))} p50=${Math.round(pct(ms, 0.5))}ms max=${Math.round(Math.max(...ms))}ms wall=${Math.round(wall)}ms | bystander n=${by.n} p50=${by.p50} max=${by.max}ms 5xx=${by.bad} slowest=${by.slowest?.p}`);
    // SQL: one attempt per 201, `draw` snapshot rows each, no orphan attempts.
    const att = await sql('SELECT a.id, a.enrollment_id e, (SELECT COUNT(*) FROM quiz_attempt_questions q WHERE q.attempt_id=a.id) n FROM quiz_attempts a WHERE a.quiz_id=?', [qid]);
    const ok201 = rs.filter((r) => r.status === 201).length;
    const wrongRows = att.filter((a) => Number(a.n) !== draw).length;
    const perEnr = {}; att.forEach((a) => { perEnr[a.e] = (perEnr[a.e] || 0) + 1; });
    const dupes = Object.values(perEnr).filter((n) => n > 1).length;
    const orphan = ls.filter((L, i) => rs[i].status !== 201 && perEnr[L.eid]).length;
    rec(`${id}-sql`, 'snapshot rows / orphan attempts', `attempts=${att.length}`, att.length === ok201 && wrongRows === 0 && dupes === 0 && orphan === 0, `attempts=${att.length} 201s=${ok201} wrongRowCount=${wrongRows} dupEnrolments=${dupes} orphansFor409=${orphan}`);
    await sleep(4000);
    const u = await one('SELECT COALESCE(SUM(usage_count),0) s FROM bank_questions WHERE bank_id=?', [b]);
    rec(`${id}-usage`, 'bank usage_count credited after commit', Number(u.s), Number(u.s) === ok201 * draw, `sum usage_count=${u.s} expected=${ok201 * draw}`);
    classes[id] = { qid, ls };
}
await scenario('C3-01', 30, 20, 10);
await scenario('C3-02', 30, 20, 30);
await scenario('C3-03', 200, 50, 10);

/* class-end: the 30 learners of C3-02 submit at once */
{
    const ls = classes['C3-02'].ls.filter((L) => L.att);
    const answers = (att) => att.questions.map((q) => ({ questionId: q.id, response: { optionId: q.options.find((o) => o.text === 'ข')?.id ?? q.options[1].id } }));
    const { out: rs, wall, by } = await withBystander(() => Promise.all(ls.map((L) => req(`/api/quizzes/attempts/${L.att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(L.att) } }))));
    const ms = rs.map((r) => r.ms);
    rec('C3-10', `${ls.length} learners submit at once (class end)`, JSON.stringify(tally(rs)), rs.every((r) => r.status < 500) && rs.every((r) => r.status === 200) && by.max < 1500,
        `${JSON.stringify(tally(rs))} p50=${Math.round(pct(ms, 0.5))}ms max=${Math.round(Math.max(...ms))}ms wall=${Math.round(wall)}ms | bystander n=${by.n} p50=${by.p50} max=${by.max}ms 5xx=${by.bad}`);
    const sub = await one('SELECT COUNT(*) n, SUM(passed) p, MIN(score) mn FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NOT NULL', [classes['C3-02'].qid]);
    rec('C3-10-sql', 'every 200 is a submitted, graded attempt', `submitted=${sub.n}`, Number(sub.n) === rs.filter((r) => r.status === 200).length, `submitted=${sub.n} passed=${sub.p} minScore=${sub.mn}`);
    // retry for any non-200: must now succeed or be idempotent
    const retry = await Promise.all(ls.map((L, i) => (rs[i].status === 200 ? null : req(`/api/quizzes/attempts/${L.att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(L.att) } }))).filter(Boolean));
    if (retry.length) rec('C3-11', 'retry of the refused submits', JSON.stringify(tally(retry)), retry.every((r) => r.status === 200), JSON.stringify(tally(retry)));
}

/* legacy POST /api/quizzes: 40 parallel from one learner, then the per-user 60/min limit */
{
    const lq = await req('/api/quizzes', { method: 'POST', cookie: admin.cookie, body: { courseId, sectionId, title: `${TAG} legacy`, passingScore: 60, maxAttempts: null, timeLimit: 0, questions: Array.from({ length: 3 }, (_, i) => ({ question: `ข้อ ${i + 1}`, options: ['ก', 'ข', 'ค'], correctAnswer: 1 })) } });
    const quizId = Number(lq.data?.quiz?.id);
    const L = await mkUserLoggedIn('c3leg'); const eid = await enrol(L.id, courseId);
    const post = () => req('/api/quizzes', { method: 'POST', cookie: L.cookie, body: { quizId, answers: ['0', '0', '0'] } });
    const t0 = Date.now();
    const { out: rs, wall, by } = await withBystander(() => Promise.all(Array.from({ length: 40 }, post)));
    const ms = rs.map((r) => r.ms);
    rec('C3-20', '40 parallel legacy POSTs from one learner', JSON.stringify(tally(rs)), rs.every((r) => r.status < 500) && by.max < 1500 && by.bad === 0,
        `${JSON.stringify(tally(rs))} p50=${Math.round(pct(ms, 0.5))}ms max=${Math.round(Math.max(...ms))}ms wall=${Math.round(wall)}ms | bystander n=${by.n} p50=${by.p50} max=${by.max}ms 5xx=${by.bad}`);
    const n200 = rs.filter((r) => r.status === 200).length;
    const stored = Number((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=?', [eid])).n);
    rec('C3-21', 'stored legacy attempts = 200 answers', `stored=${stored}`, stored === n200, `stored=${stored} 200s=${n200}`);
    // fill up to 60 in the minute (sequential), then the 61st must be 429
    const more = [];
    for (let i = rs.length; i < 60 && Date.now() - t0 < 55000; i += 1) more.push(await post());
    const r61 = await post();
    rec('C3-22', `request #${rs.length + more.length + 1} within a minute -> 429`, r61, r61.status === 429 && Boolean(code(r61)), `${ex(r61, 140)} more=${JSON.stringify(tally(more))} elapsed=${Date.now() - t0}ms retry-after=${r61.headers.get('retry-after')}`);
    const other = await mkUserLoggedIn('c3leg2'); await enrol(other.id, courseId);
    const ro = await req('/api/quizzes', { method: 'POST', cookie: other.cookie, body: { quizId, answers: ['0', '0', '0'] } });
    rec('C3-23', 'another learner is not affected by that limit', ro, ro.status === 200, ex(ro, 100));
}
saveResults('c3-burst');

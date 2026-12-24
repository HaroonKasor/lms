/*
 * QA round 11 / C4: class-end burst re-run. N learners (already started) submit at once;
 * a bystander measures latency. Also a 30-learner autosave burst.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, TAG, state, saveState, pct } from './lib.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const N = Number(process.env.QA_N || 30);
const admin = await mkUserLoggedIn('c4adm', { roles: ['ADMIN'] });
const bystander = await mkUserLoggedIn('c4by');
const courseId = await mkCourse({ extra: { has_certificate: 0 } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r11 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);
async function withBystander(burst) {
    let stop = false; const lat = [];
    const loop = (async () => { await sleep(50); while (!stop) { for (const p of ['/api/auth/me', '/api/catalog/courses', '/api/users/profile']) { const r = await req(p, { cookie: bystander.cookie, xff: '10.111.250.2' }); lat.push({ p, ms: r.ms, s: r.status }); if (stop) break; } } })();
    const t0 = performance.now(); const out = await burst(); const wall = performance.now() - t0; stop = true; await loop;
    const ms = lat.map((x) => x.ms);
    return { out, wall, by: `n=${lat.length} p50=${Math.round(pct(ms, 0.5) || 0)} max=${Math.round(Math.max(0, ...ms))}ms 5xx=${lat.filter((x) => x.s >= 500).length} over1500=${lat.filter((x) => x.ms > 1500).map((x) => x.p + ':' + Math.round(x.ms)).join(',')}`, byMax: Math.max(0, ...ms) };
}
const b = Number((await sql("INSERT INTO question_banks (organization_id, title, status, created_by, updated_at) VALUES (8, ?, 'active', ?, NOW())", [`${TAG} คลัง c4`, admin.id])).insertId);
state.banks = [...(state.banks || []), b]; saveState();
const cat = Number((await sql('INSERT INTO question_bank_categories (bank_id, name, updated_at) VALUES (?, ?, NOW())', [b, 'qa-r11'])).insertId);
const rows = []; const vals = [];
for (let i = 0; i < 30; i += 1) { rows.push("(?, ?, 'single_choice', 'easy', ?, ?, ?, 1, 'active', 1, ?, NOW())"); vals.push(b, cat, `ข้อ ${i}`, JSON.stringify([{ id: 'a', text: 'ก' }, { id: 'b', text: 'ข' }]), JSON.stringify({ correct: ['b'] }), admin.id); }
await sql(`INSERT INTO bank_questions (bank_id, category_id, type, difficulty, stem, options, answer_key, points, status, version, created_by, updated_at) VALUES ${rows.join(',')}`, vals);
const ans = (att) => att.questions.map((q) => ({ questionId: q.id, response: { optionId: q.options.find((o) => o.text === 'ข')?.id ?? q.options[1].id } }));
for (const trial of [1, 2]) {
    const qid = Number((await sql("INSERT INTO quizzes (course_id, section_id, title, passing_score, status, review_mode, shuffle_options, shuffle_questions) VALUES (?, ?, ?, 60, 'published', 'score', 1, 1)", [courseId, sectionId, `${TAG} c4-${trial}`])).insertId);
    await sql('INSERT INTO quiz_draw_rules (quiz_id, bank_id, count, order_no) VALUES (?, ?, 20, 1)', [qid, b]);
    const ls = [];
    for (let i = 0; i < N; i += 1) { const L = await mkUserLoggedIn(`c4t${trial}l${i}`); await enrol(L.id, courseId); ls.push(L); }
    for (const L of ls) { const r = await req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: L.cookie, body: {} }); L.att = r.data?.attempt; }
    await sleep(1500);
    if (trial === 1) {
        const s = await withBystander(() => Promise.all(ls.map((L) => req(`/api/quizzes/attempts/${L.att.id}/answers`, { method: 'PUT', cookie: L.cookie, body: { answers: ans(L.att) } }))));
        const ms = s.out.map((r) => r.ms);
        rec(`C4-A${trial}`, `${N} learners autosave at once`, JSON.stringify(tally(s.out)), s.out.every((r) => r.status < 500) && s.byMax < 1500, `${JSON.stringify(tally(s.out))} p50=${Math.round(pct(ms, 0.5))} max=${Math.round(Math.max(...ms))}ms | bystander ${s.by}`);
        await sleep(1500);
    }
    let diagStop = false; const diag = [];
    const diagLoop = process.env.QA_DIAG ? (async () => { while (!diagStop) { const w = await sql("SELECT COUNT(*) n FROM information_schema.INNODB_TRX"); const lw = await sql("SELECT w.REQUESTING_ENGINE_TRANSACTION_ID r, bl.OBJECT_NAME t, bl.INDEX_NAME i, bl.LOCK_MODE m, LEFT(bt.trx_query,120) q FROM performance_schema.data_lock_waits w JOIN performance_schema.data_locks bl ON bl.ENGINE_LOCK_ID=w.BLOCKING_ENGINE_LOCK_ID LEFT JOIN information_schema.INNODB_TRX bt ON bt.trx_id=w.BLOCKING_ENGINE_TRANSACTION_ID"); const pl = await sql("SELECT COUNT(*) n FROM information_schema.PROCESSLIST WHERE DB=DATABASE()"); diag.push({ t: Date.now(), trx: Number(w[0].n), conns: Number(pl[0].n), waits: lw.length, sample: lw.slice(0, 2) }); await sleep(250); } })() : null;
    const s = await withBystander(() => Promise.all(ls.map((L) => req(`/api/quizzes/attempts/${L.att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: ans(L.att) } }))));
    diagStop = true; if (diagLoop) { await diagLoop; const fsx = await import('node:fs'); fsx.writeFileSync('C:/Users/Haroon/AppData/Local/Temp/claude/s/324780344305/scratchpad/qa-r11/c4-diag-' + trial + '.json', JSON.stringify(diag, null, 1)); console.log('diag', trial, 'maxTrx', Math.max(...diag.map((d) => d.trx)), 'maxConns', Math.max(...diag.map((d) => d.conns)), 'maxWaits', Math.max(...diag.map((d) => d.waits)), JSON.stringify(diag.find((d) => d.waits)?.sample || null).slice(0, 600)); }
    const ms = s.out.map((r) => r.ms);
    const sub = await one('SELECT COUNT(*) n FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NOT NULL', [qid]);
    rec(`C4-S${trial}`, `${N} learners submit at once (class end)`, JSON.stringify(tally(s.out)), s.out.every((r) => r.status < 500) && s.byMax < 1500, `${JSON.stringify(tally(s.out))} p50=${Math.round(pct(ms, 0.5))} max=${Math.round(Math.max(...ms))}ms wall=${Math.round(s.wall)}ms submitted=${sub.n} | bystander ${s.by}`);
}
saveResults(`c4-classend-${N}`);

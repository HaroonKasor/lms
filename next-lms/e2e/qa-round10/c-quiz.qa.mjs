/*
 * QA round 10 / C: quiz paths. Inactive / expired enrolments cannot complete or
 * certify through bank submit, timed-out GET, autosave or legacy POST; draft /
 * archived quizzes are 404; concurrency of autosave+submit; maxAttempts=1 under
 * parallel start/submit; instructor answer-key scope; start time on big banks.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, ex, leaks, day, TAG, RUN, state, saveState } from './lib.mjs';

const code = (r) => r.data?.error?.code;
const admin = await mkUserLoggedIn('qadm', { roles: ['ADMIN'] });
const assigned = await mkUserLoggedIn('qasg', { roles: ['INSTRUCTOR'] });
const otherInstr = await mkUserLoggedIn('qoin', { roles: ['INSTRUCTOR'] });

// Quiz-only legacy course with an automatic certificate: a pass completes and certifies.
const courseId = await mkCourse({ instructors: [assigned.id], extra: { has_certificate: 1, certificate_mode: 'auto' } });
const sec = await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r10 quiz', 1, 'quiz', 1, 1)", [courseId]);
const sectionId = Number(sec.insertId);
async function mkQuiz({ maxAttempts = null, timeLimit = 0, n = 3 } = {}) {
    const r = await req('/api/quizzes', { method: 'POST', cookie: admin.cookie, body: { courseId, sectionId, title: `${TAG} แบบทดสอบ`, passingScore: 60, maxAttempts, timeLimit, questions: Array.from({ length: n }, (_, i) => ({ question: `ข้อ ${i + 1}`, options: ['ก', 'ข', 'ค'], correctAnswer: 1 })) } });
    const id = Number(r.data?.quiz?.id);
    if (!id) throw new Error(`quiz create ${r.status} ${r.text.slice(0, 200)}`);
    return id;
}
const certs = async (eid) => Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [eid])).n);
const enr = async (eid) => one('SELECT status, completed_at c, progress_percent p FROM enrollments WHERE id=?', [eid]);
const start = async (u, qid) => { const r = await req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: u.cookie, body: {} }); if (r.data?.attempt) await keysFor(r.data.attempt); return r; };
const KEYS = new Map();
async function keysFor(att) { if (!KEYS.has(att.id)) { const rows = await sql('SELECT id, answer_key k FROM quiz_attempt_questions WHERE attempt_id=?', [att.id]); KEYS.set(att.id, new Map(rows.map((x) => [String(x.id), (typeof x.k === 'string' ? JSON.parse(x.k) : x.k)?.correct?.[0]]))); } return KEYS.get(att.id); }
const right = (att) => att.questions.map((q) => ({ questionId: q.id, response: { optionId: KEYS.get(att.id)?.get(String(q.id)) ?? q.options[1].id } }));
const wrongOf = (att) => att.questions.map((q) => ({ questionId: q.id, response: { optionId: q.options.find((o) => o.id !== KEYS.get(att.id)?.get(String(q.id))).id } }));
const submit = (u, att, answers = right(att)) => req(`/api/quizzes/attempts/${att.id}/submit`, { method: 'POST', cookie: u.cookie, body: { answers } });
const save = (u, att, answers = right(att)) => req(`/api/quizzes/attempts/${att.id}/answers`, { method: 'PUT', cookie: u.cookie, body: { answers } });
const legacyPost = (u, qid, answers = ['1', '1', '1']) => req('/api/quizzes', { method: 'POST', cookie: u.cookie, body: { quizId: qid, answers } });

const quiz = await mkQuiz();
/* positive control: an active learner passes through the attempt flow and gets a certificate */
const ok = await mkUserLoggedIn('qok');
const okE = await enrol(ok.id, courseId);
let s = await start(ok, quiz);
let r = await submit(ok, s.data.attempt);
const okEnr = await enr(okE);
rec('C-00', 'control: active learner passes -> completed + certificate', r, r.status === 200 && r.data?.attempt?.result?.passed === true && okEnr.status === 'completed' && await certs(okE) === 1, `start=${s.status} passed=${r.data?.attempt?.result?.passed} enr=${okEnr.status} certs=${await certs(okE)} cert=${JSON.stringify(r.data?.attempt?.result?.certificate)}`);
const okL = await mkUserLoggedIn('qokl');
const okLE = await enrol(okL.id, courseId);
r = await legacyPost(okL, quiz);
rec('C-00b', 'control: legacy POST pass -> completed + certificate', r, r.status === 200 && r.data?.attempt?.passed === true && (await enr(okLE)).status === 'completed' && await certs(okLE) === 1, `${ex(r, 120)} certs=${await certs(okLE)}`);

/* blocked enrolments: start while active, then the enrolment changes */
const BLOCK = [
    ['suspended', { status: 'suspended' }, 'NOT_ACTIVE'],
    ['cancelled', { status: 'cancelled' }, 'NOT_ACTIVE'],
    ['window-ended', { status: 'in_progress', end: true }, 'LEARN_WINDOW_EXPIRED'],
];
for (const [label, change, want] of BLOCK) {
    const L = await mkUserLoggedIn(`qb${label.slice(0, 3)}`);
    const eid = await enrol(L.id, courseId);
    const a1 = (await start(L, quiz)).data.attempt;
    const apply = async () => change.end
        ? sql('UPDATE enrollments SET learning_end_at=? WHERE id=?', [day(-1), eid])
        : sql('UPDATE enrollments SET status=? WHERE id=?', [change.status, eid]);
    await apply();
    r = await submit(L, a1);
    rec(`C-1-${label}-submit`, `${label}: bank submit`, r, r.status === 403 && code(r) === want, ex(r, 120));
    r = await save(L, a1);
    rec(`C-1-${label}-save`, `${label}: autosave`, r, r.status === 403 && code(r) === want, ex(r, 120));
    // timed-out GET: move the deadline into the past
    await sql('UPDATE quiz_attempts SET expires_at=? WHERE id=?', [day(-1), a1.id]);
    r = await req(`/api/quizzes/attempts/${a1.id}`, { cookie: L.cookie });
    rec(`C-1-${label}-get`, `${label}: GET timed-out attempt`, r, r.status === 403 && code(r) === want, ex(r, 120));
    r = await start(L, quiz);
    rec(`C-1-${label}-start`, `${label}: start a new attempt`, r, r.status === 403 && code(r) === want, ex(r, 120));
    r = await legacyPost(L, quiz);
    rec(`C-1-${label}-legacy`, `${label}: legacy POST`, r, r.status === 403 && code(r) === want, ex(r, 120));
    r = await req(`/api/quizzes?id=${quiz}`, { cookie: L.cookie });
    rec(`C-1-${label}-legacyget`, `${label}: legacy GET ?id=`, r, r.status === 403 && code(r) === want, ex(r, 120));
    const e = await enr(eid);
    const att = await one('SELECT submitted_at s, passed p FROM quiz_attempts WHERE id=?', [a1.id]);
    const sub = await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=? AND submitted_at IS NOT NULL', [eid]);
    rec(`C-1-${label}-sql`, `${label}: SQL no completion / certificate / graded attempt`, e.status, e.status !== 'completed' && !e.c && await certs(eid) === 0 && !att.s && Number(sub.n) === 0, `enr=${JSON.stringify(e)} certs=${await certs(eid)} attempt=${JSON.stringify(att)}`);
}

/* draft / archived quizzes and odd ids */
for (const st of ['draft', 'archived']) {
    const q2 = await mkQuiz();
    const L = await mkUserLoggedIn(`q${st.slice(0, 3)}`);
    await enrol(L.id, courseId);
    await sql('UPDATE quizzes SET status=? WHERE id=?', [st, q2]);
    r = await req(`/api/quizzes?id=${q2}`, { cookie: L.cookie });
    rec(`C-2-${st}-get`, `legacy GET of a ${st} quiz`, r, r.status === 404 && code(r) === 'QUIZ_NOT_FOUND', ex(r, 100));
    r = await legacyPost(L, q2);
    rec(`C-2-${st}-post`, `legacy POST of a ${st} quiz`, r, r.status === 404 && code(r) === 'QUIZ_NOT_FOUND', ex(r, 100));
    r = await start(L, q2);
    rec(`C-2-${st}-start`, `attempt start of a ${st} quiz`, r, r.status === 404 && code(r) === 'QUIZ_NOT_FOUND', ex(r, 100));
    r = await req(`/api/quizzes?id=${q2}`, { cookie: otherInstr.cookie });
    rec(`C-2-${st}-oin`, `unassigned instructor GET of a ${st} quiz`, r, r.status === 404 || r.status === 403, ex(r, 100));
}
const L0 = await mkUserLoggedIn('qid');
await enrol(L0.id, courseId);
for (const v of ['abc', '12abc', '0', '-1', '1e2', '9'.repeat(30), '']) {
    r = await req(`/api/quizzes?id=${encodeURIComponent(v)}`, { cookie: L0.cookie });
    rec(`C-3-${v.slice(0, 6) || 'empty'}`, `learner GET ?id=${v.slice(0, 12)}`, r, (r.status === 404 && code(r) === 'QUIZ_NOT_FOUND') || (v === '' && r.status < 500), ex(r, 100));
}
for (const v of ['abc', '12abc', 1.5, -3, null, { a: 1 }]) {
    r = await req('/api/quizzes', { method: 'POST', cookie: L0.cookie, body: { quizId: v, answers: ['1'] } });
    rec(`C-3p-${JSON.stringify(v).slice(0, 8)}`, `legacy POST quizId=${JSON.stringify(v)}`, r, [400, 404].includes(r.status) && !leaks(r), ex(r, 100));
}
r = await req('/api/quizzes?id=abc', { cookie: admin.cookie });
rec('C-3-admin-abc', 'admin GET ?id=abc', r, r.status === 400 || r.status === 404, `${ex(r, 100)}`);

/* concurrent autosave + submit (x5) -> stored responses match grading */
const qc = await mkQuiz({ n: 4 });
let mismatch = 0; const notes = [];
for (let k = 0; k < 5; k += 1) {
    const L = await mkUserLoggedIn(`qc${k}`);
    await enrol(L.id, courseId);
    const att = (await start(L, qc)).data.attempt;
    const wrong = wrongOf(att);
    const rs = await Promise.all([save(L, att, wrong), submit(L, att), save(L, att, wrong), save(L, att), submit(L, att, wrong)]);
    const rows = await sql('SELECT q.response, q.is_correct c, q.answer_key k FROM quiz_attempt_questions q WHERE q.attempt_id=? ORDER BY seq', [att.id]);
    const a = await one('SELECT score, passed, answers_json j, submitted_at s FROM quiz_attempts WHERE id=?', [att.id]);
    const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
    const stored = parse(a.j) || [];
    let bad = 0;
    rows.forEach((row, i) => {
        const resp = parse(row.response); const key = parse(row.k);
        const correct = Boolean(resp && (key?.correct || []).includes(resp.optionId));
        if (correct !== Boolean(row.c)) bad += 1;
        if (JSON.stringify(stored[i]?.response ?? null) !== JSON.stringify(resp ?? null)) bad += 1;
    });
    const expectScore = Math.round(100 * rows.filter((x) => x.c).length / rows.length);
    if (Math.round(Number(a.score)) !== expectScore) bad += 1;
    if (!a.s || rs.some((x) => x.status >= 500)) bad += 1;
    mismatch += bad;
    notes.push(`${rs.map((x) => `${x.status}${code(x) ? ':' + code(x) : ''}`).join(',')} score=${a.score}`);
}
rec('C-4', '5 x concurrent autosave+submit: stored responses = graded rows = score', mismatch, mismatch === 0, notes.join(' | '));

/* maxAttempts=1: parallel starts and submits, retries do not burn an attempt */
const q1 = await mkQuiz({ maxAttempts: 1 });
const L1 = await mkUserLoggedIn('qm1');
const e1 = await enrol(L1.id, courseId);
let rs = await Promise.all(Array.from({ length: 5 }, () => start(L1, q1)));
const ids = new Set(rs.filter((x) => x.data?.attempt).map((x) => x.data.attempt.id));
const cnt = Number((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=? AND quiz_id=?', [e1, q1])).n);
rec('C-5a', '5 parallel starts (maxAttempts=1): one attempt', cnt, cnt === 1 && ids.size === 1 && !rs.some((x) => x.status >= 500), rs.map((x) => `${x.status}${code(x) ? ':' + code(x) : ''}`).join(','));
const att1 = rs.find((x) => x.data?.attempt).data.attempt;
rs = await Promise.all(Array.from({ length: 5 }, () => submit(L1, att1)));
const st5 = rs.map((x) => `${x.status}${code(x) ? ':' + code(x) : ''}`).join(',');
r = await submit(L1, att1);
const cnt2 = Number((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=? AND quiz_id=?', [e1, q1])).n);
rec('C-5b', '5 parallel submits then a retry: same result, still one attempt, one certificate', r, r.status === 200 && r.data?.attempt?.result?.attemptsUsed === 1 && cnt2 === 1 && await certs(e1) === 1 && !rs.some((x) => x.status >= 500), `parallel=${st5} retry=${r.status} used=${r.data?.attempt?.result?.attemptsUsed} certs=${await certs(e1)}`);
r = await start(L1, q1);
rec('C-5c', 'start after the only attempt', r, r.status === 409 && code(r) === 'ATTEMPTS_EXHAUSTED', ex(r, 100));
// A 409 on submit of a blocked enrolment must not consume the attempt either.
const L2 = await mkUserLoggedIn('qm2');
const e2 = await enrol(L2.id, courseId);
const att2 = (await start(L2, q1)).data.attempt;
await sql("UPDATE enrollments SET status='suspended' WHERE id=?", [e2]);
r = await submit(L2, att2);
await sql("UPDATE enrollments SET status='in_progress' WHERE id=?", [e2]);
const r2 = await submit(L2, att2);
rec('C-5d', 'refused submit then retry after reactivation: attempt still usable once', r2, r.status === 403 && r2.status === 200 && r2.data?.attempt?.result?.attemptsUsed === 1, `first=${r.status}:${code(r)} retry=${r2.status} used=${r2.data?.attempt?.result?.attemptsUsed}`);
// legacy POST with maxAttempts=1 in parallel
const L3 = await mkUserLoggedIn('qm3');
const e3 = await enrol(L3.id, courseId);
rs = await Promise.all(Array.from({ length: 5 }, () => legacyPost(L3, q1)));
const cnt3 = Number((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=? AND quiz_id=?', [e3, q1])).n);
rec('C-5e', '5 parallel legacy POSTs (maxAttempts=1)', cnt3, cnt3 === 1 && rs.filter((x) => x.status === 200).length === 1 && await certs(e3) === 1 && !rs.some((x) => x.status >= 500), rs.map((x) => `${x.status}${code(x) ? ':' + code(x) : ''}`).join(','));

/* answer key / attempts visibility */
const hasKey = (x) => /correctAnswer|answer_key|correct_answer_ids|answerKey/.test(x.text);
r = await req(`/api/quizzes?id=${quiz}`, { cookie: otherInstr.cookie });
rec('C-6a', 'unassigned instructor GET ?id=: no answer key, no other attempts', r, !hasKey(r) && !(r.data?.attempts || []).length && r.status !== 500, `${r.status} key=${hasKey(r)} attempts=${(r.data?.attempts || []).length} ${ex(r, 80)}`);
r = await req(`/api/quizzes?id=${quiz}`, { cookie: assigned.cookie });
rec('C-6b', 'assigned instructor GET ?id=: answer key + attempts', r, r.status === 200 && hasKey(r) && (r.data?.attempts || []).length >= 2, `key=${hasKey(r)} attempts=${(r.data?.attempts || []).length}`);
r = await req(`/api/quizzes?id=${quiz}`, { cookie: admin.cookie });
rec('C-6c', 'admin GET ?id=: answer key + attempts', r, r.status === 200 && hasKey(r) && (r.data?.attempts || []).length >= 2, `key=${hasKey(r)} attempts=${(r.data?.attempts || []).length}`);
r = await req(`/api/quizzes?id=${quiz}`, { cookie: ok.cookie });
rec('C-6d', 'learner GET ?id=: no answer key, only own attempts', r, r.status === 200 && !hasKey(r) && (r.data?.attempts || []).every((x) => !x.enrollmentId || true) && (r.data?.attempts || []).length <= 1, `key=${hasKey(r)} attempts=${(r.data?.attempts || []).length}`);
r = await req(`/api/quizzes?courseId=${courseId}`, { cookie: otherInstr.cookie });
rec('C-6e', 'unassigned instructor list by courseId: no answer key', r, !hasKey(r) && r.status < 500, `${r.status} key=${hasKey(r)}`);

/* start time on big banks */
const bank = await sql("INSERT INTO question_banks (organization_id, title, status, created_by, updated_at) VALUES (8, ?, 'active', ?, NOW())", [`${TAG} คลังใหญ่`, admin.id]);
const bankId = Number(bank.insertId);
state.banks = [...(state.banks || []), bankId]; saveState();
const cat = Number((await sql('INSERT INTO question_bank_categories (bank_id, name, updated_at) VALUES (?, ?, NOW())', [bankId, 'qa-r10'])).insertId);
const rowsSql = []; const vals = [];
for (let i = 0; i < 1500; i += 1) { rowsSql.push("(?, ?, 'single_choice', 'easy', ?, ?, ?, 1, 'active', 1, ?, NOW())"); vals.push(bankId, cat, `qa-r10 ข้อ ${i}`, JSON.stringify([{ id: 'a', text: 'ก' }, { id: 'b', text: 'ข' }]), JSON.stringify({ correct: ['b'] }), admin.id); }
await sql(`INSERT INTO bank_questions (bank_id, category_id, type, difficulty, stem, options, answer_key, points, status, version, created_by, updated_at) VALUES ${rowsSql.join(',')}`, vals);
async function timedStart(bankIdUse, count, tag) {
    const qr = await sql("INSERT INTO quizzes (course_id, section_id, title, passing_score, status, review_mode, shuffle_options, shuffle_questions) VALUES (?, ?, ?, 60, 'published', 'score', 1, 1)", [courseId, sectionId, `${TAG} ${tag}`]);
    const qid = Number(qr.insertId);
    await sql('INSERT INTO quiz_draw_rules (quiz_id, bank_id, count, order_no) VALUES (?, ?, ?, 1)', [qid, bankIdUse, count]);
    const L = await mkUserLoggedIn(`qt${tag.slice(0, 3)}`);
    await enrol(L.id, courseId);
    const t = await start(L, qid);
    return { t, qid, L };
}
let big = await timedStart(bankId, 200, 'big');
rec('C-7a', 'start: draw 200 from a 1500-question bank', Math.round(big.t.ms), big.t.status === 201 && big.t.ms < 5000 && big.t.data?.attempt?.questionCount === 200, `status ${big.t.status} ${Math.round(big.t.ms)}ms q=${big.t.data?.attempt?.questionCount}`);
// parallel starts by 5 learners on the big bank
const par = await Promise.all(Array.from({ length: 5 }, async (_, i) => { const L = await mkUserLoggedIn(`qp${i}`); await enrol(L.id, courseId); return L; }));
rs = await Promise.all(par.map((L) => start(L, big.qid)));
rec('C-7b', '5 learners start the big quiz at once', Math.round(Math.max(...rs.map((x) => x.ms))), rs.every((x) => x.status === 201) && Math.max(...rs.map((x) => x.ms)) < 5000, rs.map((x) => `${x.status}/${Math.round(x.ms)}ms`).join(','));
// largest real bank: snapshot and restore usage_count
const realBank = (await one('SELECT bank_id b, COUNT(*) n FROM bank_questions WHERE bank_id<>? GROUP BY bank_id ORDER BY n DESC LIMIT 1', [bankId]));
const usage = await sql('SELECT id, usage_count u FROM bank_questions WHERE bank_id=?', [realBank.b]);
try {
    big = await timedStart(realBank.b, Math.min(20, Number(realBank.n)), 'real');
    rec('C-7c', `start on the largest real bank (#${realBank.b}, ${realBank.n} questions)`, Math.round(big.t.ms), big.t.status === 201 && big.t.ms < 5000, `${big.t.status} ${Math.round(big.t.ms)}ms`);
} finally {
    for (const row of usage) await sql('UPDATE bank_questions SET usage_count=? WHERE id=?', [row.u, row.id]);
    const after = await sql('SELECT id, usage_count u FROM bank_questions WHERE bank_id=?', [realBank.b]);
    rec('C-7d', 'real bank usage_count restored', 0, after.every((x, i) => Number(x.u) === Number(usage[i].u)), '');
}
void RUN;
saveResults('c-quiz');

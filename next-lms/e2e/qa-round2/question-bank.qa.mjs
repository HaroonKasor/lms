/*
 * QA round 2: question bank (admin/instructor/foreign access, validation, versioning, CSV import/export,
 * rules lock, analysis access) and the learner attempt flow (answer-key secrecy in every payload,
 * snapshot immutability, deadline + grace, double submit, other learner's attempt).
 * Run from next-lms/ (dev server on :3000):  node e2e/qa-round2/question-bank.qa.mjs
 * Creates its own bank "QA-R2 …", a quiz on course 46 and qa-r2-* learners; never edits bank 1 / quiz 2.
 */
import { check, note, summary, req, session, errCode, sleep } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, enrol, createdUsers } from './fixtures.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const QB = '/api/admin/question-bank';
const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const KEY_RE = /"(answerKey|answer_key|correct|correctAnswer|accepted|pairs|explanation|isCorrect)"\s*:/;
const created = [];

// ---------------------------------------------------------------- access
const Lx = await makeLearner('qb');
for (const [label, cookie] of [['anonymous', undefined], ['learner', Lx.cookie]]) {
    const r = await req(`${QB}/banks`, { cookie });
    check(`${label} GET banks -> 401/403`, r.status === 401 || r.status === 403, `${r.status}`);
}
const b = await req(`${QB}/banks`, { method: 'POST', cookie: admin, body: { title: `QA-R2 bank ${Date.now()}`, description: 'qa' } });
const bankId = b.data?.bank?.id;
check('admin creates bank', b.status === 201 && bankId, `${b.status} ${errCode(b)}`);
created.push(`bank ${bankId}`);
const cat = await req(`${QB}/banks/${bankId}/categories`, { method: 'POST', cookie: admin, body: { name: 'หมวด QA' } });
const catId = cat.data?.category?.id;
check('admin creates category', cat.status === 201 && catId, `${cat.status} ${errCode(cat)}`);
const dupCat = await req(`${QB}/banks/${bankId}/categories`, { method: 'POST', cookie: admin, body: { name: 'หมวด QA' } });
check('duplicate category -> 409 CATEGORY_EXISTS', dupCat.status === 409, `${dupCat.status} ${errCode(dupCat)}`);
const iList = await req(`${QB}/banks?status=all`, { cookie: instr });
check('instructor list excludes admin bank', iList.status === 200 && !(iList.data?.banks || []).some((x) => x.id === bankId), `${iList.status} ids=${(iList.data?.banks || []).map((x) => x.id)}`);
for (const [m, path, body] of [['GET', `/banks/${bankId}`], ['PATCH', `/banks/${bankId}`, { title: 'pwn' }], ['DELETE', `/banks/${bankId}`], ['GET', `/banks/${bankId}/questions`],
    ['POST', `/banks/${bankId}/categories`, { name: 'x' }], ['GET', `/banks/${bankId}/export`], ['GET', `/banks/${bankId}/analysis`]]) {
    const r = await req(`${QB}${path}`, { method: m, cookie: instr, body });
    check(`instructor ${m} foreign ${path.replace(String(bankId), ':id')} -> 404`, r.status === 404, `${r.status} ${errCode(r)}`);
}

// ---------------------------------------------------------------- question validation
const mk = (o) => req(`${QB}/banks/${bankId}/questions`, { method: 'POST', cookie: admin, body: { categoryId: catId, difficulty: 'easy', points: 1, ...o } });
const good = {
    single: { type: 'single_choice', stem: 'ข้อ 1 =HYPERLINK("http://evil","x")', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], answerKey: { correct: ['b'] }, explanation: 'เพราะ B' },
    multi: { type: 'multiple_choice', stem: 'ข้อ 2', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], answerKey: { correct: ['a', 'c'] } },
    tf: { type: 'true_false', stem: 'ข้อ 3', answerKey: { correct: ['true'] } },
    fill: { type: 'fill_blank', stem: 'ข้อ 4', answerKey: { accepted: ['VLOOKUP'] } },
    match: { type: 'matching', stem: 'ข้อ 5', options: { left: [{ id: 'l1', text: 'ซ้าย1' }, { id: 'l2', text: 'ซ้าย2' }], right: [{ id: 'r1', text: 'ขวา1' }, { id: 'r2', text: 'ขวา2' }] }, answerKey: { pairs: { l1: 'r2', l2: 'r1' } } },
};
const qIds = {};
for (const [k, body] of Object.entries(good)) {
    const r = await mk(body);
    qIds[k] = r.data?.question?.id;
    check(`create ${k} question`, r.status === 201 && qIds[k], `${r.status} ${errCode(r)} ${r.data?.error?.field || ''}`);
}
for (const [label, body] of [
    ['stem 4001', { ...good.single, stem: 'x'.repeat(4001) }], ['9 options', { ...good.single, options: Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, text: 'x' })) }],
    ['single with 2 correct', { ...good.single, answerKey: { correct: ['a', 'b'] } }], ['correct id not an option', { ...good.single, answerKey: { correct: ['z'] } }],
    ['duplicate option ids', { ...good.single, options: [{ id: 'a', text: 'A' }, { id: 'a', text: 'B' }] }],
    ['mediaUrl external', { ...good.single, mediaUrl: 'https://evil.example/x.png' }], ['mediaUrl protocol-relative', { ...good.single, mediaUrl: '//evil.example/x.png' }],
    ['mediaUrl backslash', { ...good.single, mediaUrl: '/\\evil.example/x.png' }], ['mediaUrl javascript', { ...good.single, mediaUrl: 'javascript:alert(1)' }],
    ['points 0.4', { ...good.single, points: 0.4 }], ['points "1"', { ...good.single, points: '1' }], ['points 100.001', { ...good.single, points: 100.001 }],
    ['21 tags', { ...good.single, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }], ['exclusionGroup space', { ...good.single, exclusionGroup: 'a b' }],
    ['type essay', { ...good.single, type: 'essay' }], ['difficulty extreme', { ...good.single, difficulty: 'extreme' }],
    ['matching pair to missing right', { ...good.match, answerKey: { pairs: { l1: 'r9', l2: 'r1' } } }], ['matching right reused', { ...good.match, answerKey: { pairs: { l1: 'r1', l2: 'r1' } } }],
    ['fill 11 accepted', { ...good.fill, answerKey: { accepted: Array.from({ length: 11 }, (_, i) => `a${i}`) } }],
    ['categoryId of other bank', { ...good.single, categoryId: 1 }], ['stem object', { ...good.single, stem: { a: 1 } }],
]) {
    const r = await mk(body);
    check(`question rejects ${label}`, r.status === 400 || r.status === 404, `${r.status} ${errCode(r)}`);
    if (r.status === 201) created.push(`question ${r.data?.question?.id} (${label})`);
}
const v0 = (await req(`${QB}/questions/${qIds.single}`, { cookie: admin })).data?.question?.version;
const pv = await req(`${QB}/questions/${qIds.single}`, { method: 'PATCH', cookie: admin, body: { stem: 'ข้อ 1 แก้แล้ว' } });
check('content PATCH bumps version', pv.status === 200 && pv.data?.question?.version === v0 + 1, `${pv.status} ${v0}->${pv.data?.question?.version}`);
const pTag = await req(`${QB}/questions/${qIds.single}`, { method: 'PATCH', cookie: admin, body: { tags: ['x'] } });
check('tags-only PATCH does not bump version', pTag.data?.question?.version === v0 + 1, `${pTag.status} v=${pTag.data?.question?.version}`);
const pCat = await req(`${QB}/questions/${qIds.single}`, { method: 'PATCH', cookie: admin, body: { categoryId: 1 } });
check('PATCH categoryId to another bank -> 400/404', pCat.status === 400 || pCat.status === 404, `${pCat.status} ${errCode(pCat)}`);
const iq = await req(`${QB}/questions/${qIds.single}`, { cookie: instr });
check('instructor GET foreign question -> 404', iq.status === 404, `${iq.status} ${errCode(iq)}`);
const lq = await req(`${QB}/banks/${bankId}/questions`, { cookie: admin });
check('question list has no answer keys', lq.status === 200 && !KEY_RE.test(lq.text), `${lq.status} ${(lq.text.match(KEY_RE) || [''])[0]}`);
for (const qs of ['pageSize=101', 'page=0', 'type=evil', 'q=%25', 'difficulty=x']) {
    const r = await req(`${QB}/banks/${bankId}/questions?${qs}`, { cookie: admin });
    note(`question list ?${qs}`, `${r.status} ${errCode(r) || ''} total=${r.data?.total}`);
}

// ---------------------------------------------------------------- CSV import / export
async function upload(csv, { dryRun = true, name = 'q.csv', type = 'text/csv' } = {}) {
    const fd = new FormData();
    fd.append('file', new Blob([csv], { type }), name);
    const r = await fetch(`${process.env.QA_BASE || 'http://localhost:3000'}${QB}/banks/${bankId}/import${dryRun ? '?dryRun=1' : ''}`, { method: 'POST', headers: { cookie: admin }, body: fd });
    const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { /* */ }
    return { status: r.status, data, text };
}
const H = 'category,type,difficulty,stem,option_a,option_b,option_c,option_d,option_e,option_f,option_g,option_h,answer,explanation,points,tags,exclusion_group';
const csvOk = `${H}\nหมวด CSV,single_choice,easy,"=cmd|' /C calc'!A0",A,B,,,,,,,B,,1,,\nหมวด CSV,true_false,medium,@SUM(1+1),,,,,,,,,ถูก,,1,,\n`;
const before = (await q('SELECT COUNT(*) n FROM bank_questions WHERE bank_id=?', [bankId]))[0].n;
const dry = await upload(csvOk);
const afterDry = (await q('SELECT COUNT(*) n FROM bank_questions WHERE bank_id=?', [bankId]))[0].n;
check('CSV dry run 200 and writes nothing', dry.status === 200 && dry.data?.dryRun === true && before === afterDry, `${dry.status} ${errCode(dry) || ''} totals=${JSON.stringify(dry.data?.totals)} ${before}->${afterDry}`);
const csvBad = `${csvOk}หมวด CSV,single_choice,easy,stem,A,B,,,,,,,Z,,1,,\n`;
const real = await upload(csvBad, { dryRun: false });
const afterBad = (await q('SELECT COUNT(*) n FROM bank_questions WHERE bank_id=?', [bankId]))[0].n;
check('CSV with one bad row -> 422 IMPORT_HAS_ERRORS, nothing written', real.status === 422 && afterBad === before, `${real.status} ${errCode(real)} ${before}->${afterBad}`);
const realOk = await upload(csvOk, { dryRun: false });
check('CSV good import 200', realOk.status === 200 && realOk.data?.imported === 2, `${realOk.status} ${errCode(realOk)} ${JSON.stringify(realOk.data).slice(0, 120)}`);
const exp = await req(`${QB}/banks/${bankId}/export`, { cookie: admin, json: false });
const dangerous = exp.text.split(/\r?\n/).flatMap((line) => line.split(',')).filter((cell) => /^"?[=+@\t\r-]/.test(cell) && !/^"?'/.test(cell));
check('export neutralises formula cells', exp.status === 200 && dangerous.length === 0, `${exp.status} dangerous=${dangerous.slice(0, 3).join(' | ')}`);
for (const [label, body, opts] of [
    ['latin1 bytes', Buffer.from(`${H}\nหมวด,single_choice,easy,`, 'utf8').subarray(0, 50).toString('latin1') + '\xff\xfe\n', {}],
    ['UTF-16 BOM', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(H, 'utf16le')]), {}],
    ['empty', '', {}], ['header only', `${H}\n`, {}], ['missing columns', 'category,type\nx,y\n', {}], ['NUL byte', `${H}\nหมวด,single_choice,easy,a\0b,A,B,,,,,,,A,,1,,\n`, {}],
    ['exe renamed', Buffer.from('MZ\x90\x00\x03'), { name: 'x.csv', type: 'application/octet-stream' }],
]) {
    const r = await upload(body, opts);
    check(`CSV ${label} -> 4xx`, r.status >= 400 && r.status < 500, `${r.status} ${errCode(r)}`);
}
const big = `${H}\n${'หมวด,true_false,easy,x,,,,,,,,,true,,1,,\n'.repeat(30000)}`;
const rb = await upload(big);
check('CSV > 1 MiB -> 413 FILE_TOO_LARGE', rb.status === 413, `${rb.status} ${errCode(rb)} size=${Buffer.byteLength(big)}`);
const rows1001 = `${H}\n${'หมวด,true_false,easy,x,,,,,,,,,true,,1,,\n'.repeat(1001)}`;
const rr = await upload(rows1001);
check('CSV 1001 rows -> TOO_MANY_ROWS', rr.status === 400 && errCode(rr) === 'TOO_MANY_ROWS', `${rr.status} ${errCode(rr)}`);

// ---------------------------------------------------------------- quiz builder on course 46 (admin) + rules
const qz = await req(`${QB}/quizzes`, { method: 'POST', cookie: admin, body: { courseId: 46, title: 'QA-R2 quiz', passingScore: 60, timeLimitMin: 1, maxAttempts: 2, status: 'published', reviewMode: 'answers', fixedQuestionIds: [qIds.single, qIds.multi, qIds.tf, qIds.fill, qIds.match] } });
const quizId = qz.data?.quiz?.id;
check('admin creates bank quiz on course 46', qz.status === 201 && quizId, `${qz.status} ${errCode(qz)} ${qz.data?.error?.field || ''}`);
created.push(`quiz ${quizId} (course 46)`);
const iQuiz = await req(`${QB}/quizzes`, { method: 'POST', cookie: instr, body: { courseId: 46, title: 'pwn', passingScore: 1, rules: [{ bankId, count: 1 }] } });
check('instructor quiz drawing from a foreign bank refused', iQuiz.status >= 400, `${iQuiz.status} ${errCode(iQuiz)}`);
if (iQuiz.status === 201) created.push(`quiz ${iQuiz.data?.quiz?.id} (instructor, foreign bank!)`);
const tooMany = await req(`${QB}/quizzes/${quizId}/rules`, { method: 'PUT', cookie: admin, body: { fixedQuestionIds: [], rules: [{ bankId, categoryId: catId, count: 50 }] } });
check('rules beyond stock -> 400 INSUFFICIENT_QUESTIONS', tooMany.status === 400 && errCode(tooMany) === 'INSUFFICIENT_QUESTIONS', `${tooMany.status} ${errCode(tooMany)}`);
// exclusion group: 2 questions in one group, rule count 2 from a category with only those
const exCat = (await req(`${QB}/banks/${bankId}/categories`, { method: 'POST', cookie: admin, body: { name: 'หมวดกลุ่ม' } })).data?.category?.id;
for (let i = 0; i < 2; i += 1) await mk({ ...good.tf, categoryId: exCat, stem: `กลุ่ม ${i}`, exclusionGroup: 'G1' });
const exRule = await req(`${QB}/quizzes/${quizId}/rules`, { method: 'PUT', cookie: admin, body: { fixedQuestionIds: [], rules: [{ bankId, categoryId: exCat, count: 2 }] } });
check('rule needing 2 from one exclusion group -> 400 INSUFFICIENT_QUESTIONS', exRule.status === 400, `${exRule.status} ${errCode(exRule)}`);
const restoreRules = await req(`${QB}/quizzes/${quizId}/rules`, { method: 'PUT', cookie: admin, body: { fixedQuestionIds: [qIds.single, qIds.multi, qIds.tf, qIds.fill, qIds.match], rules: [] } });
check('reset rules to fixed questions', restoreRules.status === 200, `${restoreRules.status} ${errCode(restoreRules)}`);
const arch = await req(`${QB}/questions/${qIds.tf}`, { method: 'DELETE', cookie: admin });
check('archive a fixed question -> 409 QUESTION_IN_USE', arch.status === 409, `${arch.status} ${errCode(arch)}`);

// ---------------------------------------------------------------- learner attempts
const A = await makeLearner('att'); const B = await makeLearner('att2');
await enrol(A.cookie, 46, 46); await enrol(B.cookie, 46, 46);
const summaryQ = await req(`/api/quizzes?id=${quizId}`, { cookie: A.cookie });
check('GET /api/quizzes?id= (bank) has no keys', summaryQ.status === 200 && !KEY_RE.test(summaryQ.text), `${summaryQ.status} ${(summaryQ.text.match(KEY_RE) || [''])[0]}`);
const legacy1 = await req('/api/quizzes?id=1', { cookie: A.cookie });
check('GET legacy quiz 1 as learner has no keys', !KEY_RE.test(legacy1.text) && !/"(isCorrect|correct_answer|correctIndex|answer)"\s*:/.test(legacy1.text), `${legacy1.status} ${(legacy1.text.match(/"(\w*[Cc]orrect\w*|answer\w*)"\s*:/) || [''])[0]}`);
const staff = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: admin });
check('admin cannot start attempt', staff.status === 403, `${staff.status} ${errCode(staff)}`);
const notEnr = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: Lx.cookie });
check('not-enrolled learner -> 403 ENROLLMENT_REQUIRED', notEnr.status === 403 && errCode(notEnr) === 'ENROLLMENT_REQUIRED', `${notEnr.status} ${errCode(notEnr)}`);
const legacyPost = await req('/api/quizzes', { method: 'POST', cookie: A.cookie, body: { quizId, answers: {} } });
check('legacy POST on bank quiz -> 409 ATTEMPT_FLOW_REQUIRED', legacyPost.status === 409 && errCode(legacyPost) === 'ATTEMPT_FLOW_REQUIRED', `${legacyPost.status} ${errCode(legacyPost)}`);
const parStart = await Promise.all(Array.from({ length: 4 }, () => req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: A.cookie })));
const openCount = (await q('SELECT COUNT(*) n FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NULL AND enrollment_id IN (SELECT id FROM enrollments WHERE user_id=?)', [quizId, A.id]))[0].n;
check('parallel x4 start -> one open attempt', openCount === 1, `${parStart.map((r) => r.status).join(',')} open=${openCount}`);
const st = parStart.find((r) => r.status === 201 || r.status === 200);
const att = st?.data?.attempt;
check('attempt payload has no answer key fields', st && !KEY_RE.test(st.text), (st?.text.match(KEY_RE) || ['clean'])[0]);
const types = Object.fromEntries((att?.questions || []).map((x) => [x.type, x]));
check('matching question uses matching{left,right} without pairs', !!types.matching?.matching && !('pairs' in (types.matching || {})), JSON.stringify(types.matching || {}).slice(0, 120));
const g1 = await req(`/api/quizzes/attempts/${att?.id}`, { cookie: A.cookie });
check('GET attempt (in progress) has no keys', g1.status === 200 && !KEY_RE.test(g1.text), `${g1.status} ${(g1.text.match(KEY_RE) || [''])[0]}`);
for (const [m, path, body] of [['GET', ''], ['PUT', '/answers', { answers: [] }], ['POST', '/submit', {}]]) {
    const r = await req(`/api/quizzes/attempts/${att?.id}${path}`, { method: m, cookie: B.cookie, body });
    check(`other learner ${m} attempt${path} -> 404`, r.status === 404 && errCode(r) === 'ATTEMPT_NOT_FOUND', `${r.status} ${errCode(r)}`);
}
const qOf = (t) => types[t]?.id;
for (const [label, answers] of [
    ['unknown question id', [{ questionId: 99999999, response: { optionId: 'a' } }]], ['single with optionIds', [{ questionId: qOf('single_choice'), response: { optionIds: ['a'] } }]],
    ['single unknown option', [{ questionId: qOf('single_choice'), response: { optionId: 'zz' } }]], ['fill object text', [{ questionId: qOf('fill_blank'), response: { text: { a: 1 } } }]],
    ['matching unknown left', [{ questionId: qOf('matching'), response: { pairs: { l9: 'r1' } } }]], ['201 answers', Array.from({ length: 201 }, () => ({ questionId: qOf('true_false'), response: { optionId: 'true' } }))],
    ['answers object', { a: 1 }],
]) {
    const r = await req(`/api/quizzes/attempts/${att?.id}/answers`, { method: 'PUT', cookie: A.cookie, body: { answers } });
    check(`save rejects ${label} -> 400 INVALID_ANSWERS`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const save = await req(`/api/quizzes/attempts/${att?.id}/answers`, { method: 'PUT', cookie: A.cookie, body: { answers: [{ questionId: qOf('true_false'), response: { optionId: 'true' } }, { questionId: qOf('fill_blank'), response: { text: '  vlookup ' } }] } });
check('autosave 200 and no keys', save.status === 200 && !KEY_RE.test(save.text), `${save.status} ${errCode(save)} ${(save.text.match(KEY_RE) || [''])[0]}`);
// snapshot immutability
await req(`${QB}/questions/${qIds.tf}`, { method: 'PATCH', cookie: admin, body: { stem: 'แก้หลังเริ่มสอบ', answerKey: { correct: ['false'] } } });
const g2 = await req(`/api/quizzes/attempts/${att?.id}`, { cookie: A.cookie });
const tfNow = (g2.data?.attempt?.questions || []).find((x) => x.type === 'true_false');
check('snapshot keeps the original stem after a bank edit', tfNow?.stem === 'ข้อ 3', `stem=${tfNow?.stem}`);
// rules locked once attempts exist
const locked = await req(`${QB}/quizzes/${quizId}/rules`, { method: 'PUT', cookie: admin, body: { fixedQuestionIds: [qIds.single], rules: [] } });
check('rules locked after an attempt -> 409 QUIZ_RULES_LOCKED', locked.status === 409 && errCode(locked) === 'QUIZ_RULES_LOCKED', `${locked.status} ${errCode(locked)}`);
// parallel double submit
const subs = await Promise.all(Array.from({ length: 5 }, () => req(`/api/quizzes/attempts/${att?.id}/submit`, { method: 'POST', cookie: A.cookie, body: {} })));
const scores = new Set(subs.map((r) => JSON.stringify(r.data?.attempt?.result?.score)));
check('parallel x5 submit -> all 200 with one result', subs.every((r) => r.status === 200) && scores.size === 1, `${subs.map((r) => r.status).join(',')} scores=${[...scores]}`);
const graded = await q('SELECT COUNT(*) n, MAX(score) s FROM quiz_attempts WHERE id=? AND submitted_at IS NOT NULL', [att?.id]);
note('submitted attempt row', JSON.stringify(graded));
const sTf = (subs[0].data?.attempt?.questions || []).find((x) => x.type === 'true_false');
check('graded against the snapshot key (true), not the edited bank key', sTf?.isCorrect === true, `isCorrect=${sTf?.isCorrect}`);
const after = await req(`/api/quizzes/attempts/${att?.id}/answers`, { method: 'PUT', cookie: A.cookie, body: { answers: [] } });
check('save after submit -> 409 ATTEMPT_SUBMITTED', after.status === 409 && errCode(after) === 'ATTEMPT_SUBMITTED', `${after.status} ${errCode(after)}`);
// deadline + grace on a second attempt
const s2 = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: A.cookie });
const att2 = s2.data?.attempt;
check('second attempt starts', s2.status === 201 || s2.status === 200, `${s2.status} ${errCode(s2)}`);
const tfId2 = (att2?.questions || []).find((x) => x.type === 'true_false')?.id;
await q('UPDATE quiz_attempts SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 SECOND) WHERE id=?', [att2?.id]);
const inGrace = await req(`/api/quizzes/attempts/${att2?.id}/answers`, { method: 'PUT', cookie: A.cookie, body: { answers: [{ questionId: tfId2, response: { optionId: 'true' } }] } });
await q('UPDATE quiz_attempts SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 40 SECOND) WHERE id=?', [att2?.id]);
const late = await req(`/api/quizzes/attempts/${att2?.id}/answers`, { method: 'PUT', cookie: A.cookie, body: { answers: [{ questionId: tfId2, response: { optionId: 'false' } }] } });
note('save 10 s after expiry (inside grace)', `${inGrace.status} ${errCode(inGrace) || ''}`);
check('save 40 s after expiry -> 409 ATTEMPT_EXPIRED', late.status === 409 && errCode(late) === 'ATTEMPT_EXPIRED', `${late.status} ${errCode(late)}`);
const lateSub = await req(`/api/quizzes/attempts/${att2?.id}/submit`, { method: 'POST', cookie: A.cookie, body: { answers: [{ questionId: tfId2, response: { optionId: 'false' } }] } });
check('late submit grades saved answers with timedOut', lateSub.status === 200 && lateSub.data?.attempt?.result?.timedOut === true, `${lateSub.status} ${errCode(lateSub)} result=${JSON.stringify(lateSub.data?.attempt?.result || {}).slice(0, 120)}`);
const exhausted = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: A.cookie });
check('third start with maxAttempts 2 -> 409 ATTEMPTS_EXHAUSTED', exhausted.status === 409 && errCode(exhausted) === 'ATTEMPTS_EXHAUSTED', `${exhausted.status} ${errCode(exhausted)}`);
// item analysis access
for (const [label, cookie, ok] of [['admin', admin, true], ['instructor (course 46 instructor, foreign bank)', instr, null], ['learner', A.cookie, false]]) {
    const r = await req(`${QB}/quizzes/${quizId}/analysis`, { cookie });
    if (ok === null) note(`analysis ${label}`, `${r.status} ${errCode(r) || ''}`);
    else check(`analysis ${label}`, ok ? r.status === 200 : (r.status === 401 || r.status === 403), `${r.status} ${errCode(r) || ''}`);
}
const ibank = await req(`${QB}/banks/1/analysis`, { cookie: instr });
check('instructor analysis on own bank 1', ibank.status === 200, `${ibank.status}`);
// demo exam quiz 2 (bank-backed, EXAM round overrides) as a fresh learner enrolled in 252
const X = await makeLearner('exam');
const ex = await enrol(X.cookie, 252, 252);
const s3 = await req('/api/quizzes/2/attempts', { method: 'POST', cookie: X.cookie });
check('EXAM quiz 2 attempt has no keys', (s3.status === 201 || s3.status === 200) && !KEY_RE.test(s3.text), `enrol=${ex.status} start=${s3.status} ${errCode(s3) || ''} ${(s3.text.match(KEY_RE) || [''])[0]}`);
note('EXAM round override: timeLimitMin / questionCount', `${s3.data?.attempt?.timeLimitMin} / ${s3.data?.attempt?.questionCount}`);

console.log('\nCreated:', [...created, ...createdUsers].join(' | '));
process.exit(summary() ? 1 : 0);

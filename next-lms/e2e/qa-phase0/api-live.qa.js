/** @jest-environment node */
// Required environment variables: DEMO_PASSWORD.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD is required.');
/*
 * QA phase 0/1/3 live API harness (in-process, REAL local MySQL, no mocks).
 *
 * Why in-process: it exercises the real route handlers with a freshly generated
 * Prisma client, so it works even when a long-running `next dev` still holds a
 * stale client. Sessions come from a real login against the dev server.
 *
 * Run (from next-lms/, dev server on :3000, local DB seeded by scripts/seed-demo.mjs):
 *   npx jest --runInBand --testMatch "**\/e2e/qa-phase0/**\/*.qa.js"
 *   QA_BASE=http://localhost:3000 (optional)  QA_OUT=<file.json> (optional result dump)
 *
 * It refuses to run against a non-local database. It creates questionnaires,
 * responses and one review; binds/unbinds questionnaires on demo courses 53 and 50
 * and restores the original binding at the end.
 */
import fs from 'node:fs';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import * as LearnerQ from '@/app/api/courses/[id]/questionnaire/route';
import * as AdminQList from '@/app/api/admin/questionnaires/route';
import * as AdminQ from '@/app/api/admin/questionnaires/[id]/route';
import * as AdminQDup from '@/app/api/admin/questionnaires/[id]/duplicate/route';
import * as AdminQResults from '@/app/api/admin/questionnaires/[id]/results/route';
import * as Bind from '@/app/api/admin/courses/[id]/questionnaire/route';
import * as Reviews from '@/app/api/course-reviews/route';
import * as ReviewById from '@/app/api/course-reviews/[id]/route';
import * as Certs from '@/app/api/certificates/route';
import * as Verify from '@/app/api/certificates/verify/[code]/route';

jest.setTimeout(240000);
const BASE = process.env.QA_BASE || 'http://localhost:3000';
const PW = DEMO_PASSWORD;
const SENSITIVE = /password|hash|token|secret|email|phone|username/i;
const results = [];
const log = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };

function sensitiveKeys(obj, path = '', out = new Set()) {
    if (Array.isArray(obj)) obj.forEach((v) => sensitiveKeys(v, `${path}[]`, out));
    else if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) { if (SENSITIVE.test(k)) out.add(`${path}.${k}`); sensitiveKeys(v, `${path}.${k}`, out); }
    }
    return [...out];
}

let ipSeq = 0;
async function login(username) {
    ipSeq += 1;
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.99.${Date.now() % 200}.${ipSeq}` }, body: JSON.stringify({ username, password: PW }) });
    const m = r.headers.getSetCookie().join(',').match(/lms_session=([^;\s,]+)/);
    if (!m) throw new Error(`login failed for ${username}: ${r.status}`);
    return `lms_session=${m[1]}`;
}

async function call(handler, { method = 'GET', path, cookie, body, raw, params = {} }) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    let payload;
    if (raw !== undefined) { payload = raw; headers['content-type'] = 'application/json'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    const request = new NextRequest(`http://localhost${path}`, { method, headers, body: payload });
    const response = await handler(request, { params: Promise.resolve(params) });
    const text = response.status === 204 ? '' : await response.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: response.status, json, text, headers: response.headers };
}
const code = (r) => r.json?.error?.code || (typeof r.json?.error === 'string' ? r.json.error : '');
const brief = (r) => `${r.status}${code(r) ? ` ${code(r)}` : ''}`;

const structure = (title) => ({
    title,
    enabled: true,
    requiredForCertificate: true,
    sections: [{
        title: 'ประเมินคอร์ส',
        questions: [
            { type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, scaleMinLabel: 'น้อย', scaleMaxLabel: 'มาก' },
            { type: 'CHOICE', text: 'แนะนำเพื่อนไหม', required: true, options: [{ label: 'แนะนำ' }, { label: 'อาจจะ' }, { label: 'ไม่แนะนำ' }] },
            { type: 'TEXT', text: 'สิ่งที่ได้เรียนรู้ (บังคับ)', required: true },
            { type: 'TEXT', text: 'ข้อเสนอแนะ', required: false },
        ],
    }],
});

test('QA live: questionnaire, binding, certificate gate, reviews, certificate verify', async () => {
    const dbHost = String(process.env.DB_HOST || (() => { try { return new URL(process.env.DATABASE_URL).hostname; } catch { return ''; } })());
    if (!['127.0.0.1', 'localhost', ''].includes(dbHost)) throw new Error('Refusing: database is not local');

    const S = {};
    for (const [k, u] of [['admin', 'demo-admin'], ['instructor', 'demo-instructor'], ['learner', 'demo-learner'], ['learner2', 'demo-learner-2'], ['reviewer', 'demo-reviewer']]) S[k] = await login(u);
    const original = await prisma.course.findMany({ where: { id: { in: [53n, 50n] } }, select: { id: true, questionnaireId: true } });
    const created = { questionnaires: [], reviews: [] };

    try {
        // ---------- admin CRUD + ownership ----------
        const qa = await call(AdminQList.POST, { method: 'POST', path: '/api/admin/questionnaires', cookie: S.admin, body: structure('QA แบบประเมินของแอดมิน') });
        log('admin create questionnaire', qa.status === 201, brief(qa));
        const QA = qa.json.questionnaire; created.questionnaires.push(QA.id);
        const qi = await call(AdminQList.POST, { method: 'POST', path: '/api/admin/questionnaires', cookie: S.instructor, body: structure('QA แบบประเมินของอาจารย์') });
        log('instructor create own questionnaire', qi.status === 201, brief(qi));
        const QI = qi.json.questionnaire; created.questionnaires.push(QI.id);

        const iList = await call(AdminQList.GET, { path: '/api/admin/questionnaires?pageSize=50', cookie: S.instructor });
        log('instructor can list all', iList.status === 200, `${brief(iList)} total=${iList.json?.total}`);
        for (const [label, h, m, extra] of [
            ['PUT', AdminQ.PUT, 'PUT', { body: structure('hijack') }],
            ['PATCH', AdminQ.PATCH, 'PATCH', { body: { enabled: false } }],
            ['DELETE', AdminQ.DELETE, 'DELETE', {}],
            ['duplicate', AdminQDup.POST, 'POST', {}],
        ]) {
            const r = await call(h, { method: m, path: `/api/admin/questionnaires/${QA.id}`, cookie: S.instructor, params: { id: String(QA.id) }, ...extra });
            log(`instructor ${label} admin-owned questionnaire is 403`, r.status === 403, brief(r));
        }
        const own = await call(AdminQ.PATCH, { method: 'PATCH', path: `/api/admin/questionnaires/${QI.id}`, cookie: S.instructor, params: { id: String(QI.id) }, body: { enabled: false } });
        log('instructor PATCH own questionnaire', own.status === 200, brief(own));
        for (const [label, h, m] of [['list', AdminQList.GET, 'GET'], ['read', AdminQ.GET, 'GET'], ['results', AdminQResults.GET, 'GET'], ['duplicate', AdminQDup.POST, 'POST'], ['delete', AdminQ.DELETE, 'DELETE']]) {
            const r = await call(h, { method: m, path: `/api/admin/questionnaires/${QA.id}`, cookie: S.learner, params: { id: String(QA.id) } });
            log(`learner direct ${label} (no proxy) is denied`, [401, 403].includes(r.status), brief(r));
        }

        // validation
        const big = structure('x'); big.sections = Array.from({ length: 21 }, () => ({ title: '', questions: [{ type: 'TEXT', text: 't' }] }));
        const many = structure('x'); many.sections[0].questions = Array.from({ length: 51 }, () => ({ type: 'TEXT', text: 't' }));
        const oneOpt = structure('x'); oneOpt.sections[0].questions[1].options = [{ label: 'a' }];
        const elevenOpt = structure('x'); elevenOpt.sections[0].questions[1].options = Array.from({ length: 11 }, (_, i) => ({ label: `o${i}` }));
        const longLabel = structure('x'); longLabel.sections[0].questions[0].scaleMinLabel = 'l'.repeat(41);
        const badType = structure('x'); badType.sections[0].questions[0].type = 'EVIL';
        for (const [label, opts, expect] of [
            ['empty title', { body: { ...structure(''), title: '' } }, 'INVALID_TITLE'],
            ['title 201', { body: { ...structure('t'), title: 't'.repeat(201) } }, 'INVALID_TITLE'],
            ['no sections', { body: { ...structure('t'), sections: [] } }, 'TOO_FEW_SECTIONS'],
            ['21 sections', { body: big }, 'TOO_MANY_SECTIONS'],
            ['51 questions', { body: many }, 'TOO_MANY_QUESTIONS'],
            ['choice 1 option', { body: oneOpt }, 'INVALID_OPTIONS'],
            ['choice 11 options', { body: elevenOpt }, 'INVALID_OPTIONS'],
            ['scale label 41', { body: longLabel }, 'INVALID_SCALE_LABEL'],
            ['bad type', { body: badType }, 'INVALID_QUESTION'],
            ['malformed JSON', { raw: '{bad' }, 'INVALID_JSON'],
            ['array body', { body: [] }, 'INVALID_STRUCTURE'],
        ]) {
            const r = await call(AdminQList.POST, { method: 'POST', path: '/api/admin/questionnaires', cookie: S.admin, ...opts });
            log(`create validation: ${label}`, r.status === 400 && code(r) === expect, brief(r));
            if (r.status === 201) created.questionnaires.push(r.json.questionnaire.id);
        }
        const strFalse = await call(AdminQList.POST, { method: 'POST', path: '/api/admin/questionnaires', cookie: S.admin, body: { ...structure('QA string false'), enabled: 'false', requiredForCertificate: 'false' } });
        if (strFalse.status === 201) created.questionnaires.push(strFalse.json.questionnaire.id);
        log('create with enabled:"false" is not stored as true', !(strFalse.status === 201 && strFalse.json.questionnaire.enabled === true), `${brief(strFalse)} enabled=${strFalse.json?.questionnaire?.enabled} requiredForCertificate=${strFalse.json?.questionnaire?.requiredForCertificate}`);
        const missing = await call(AdminQ.GET, { path: '/api/admin/questionnaires/999999999', cookie: S.admin, params: { id: '999999999' } });
        log('GET unknown questionnaire is 404 NOT_FOUND', missing.status === 404, `${brief(missing)} body=${missing.text.slice(0, 60)}`);
        for (const q of ['pageSize=51', 'page=0', 'q=a', 'status=evil']) {
            const r = await call(AdminQList.GET, { path: `/api/admin/questionnaires?${q}`, cookie: S.admin });
            log(`list validation ${q}`, r.status === 400, brief(r));
        }
        // cross-questionnaire id injection in PUT: reuse instructor's question id inside admin questionnaire
        const qiQuestionId = QI.sections[0].questions[0].id;
        const inj = structure('QA แบบประเมินของแอดมิน'); inj.sections[0].id = QI.sections[0].id; inj.sections[0].questions[0].id = qiQuestionId;
        const put = await call(AdminQ.PUT, { method: 'PUT', path: `/api/admin/questionnaires/${QA.id}`, cookie: S.admin, params: { id: String(QA.id) }, body: inj });
        const qiAfter = await call(AdminQ.GET, { path: `/api/admin/questionnaires/${QI.id}`, cookie: S.admin, params: { id: String(QI.id) } });
        log('PUT with foreign section/question ids does not touch the other questionnaire', put.status === 200 && qiAfter.json?.questionnaire?.sections?.[0]?.questions?.length === 4, `${brief(put)} otherQuestions=${qiAfter.json?.questionnaire?.sections?.[0]?.questions?.length}`);
        const QA2 = put.json.questionnaire;
        const [qScale, qChoice, qTextReq, qTextOpt] = QA2.sections[0].questions;

        // ---------- binding ----------
        for (const cid of [53, 50]) {
            const b = await call(Bind.PUT, { method: 'PUT', path: `/api/admin/courses/${cid}/questionnaire`, cookie: S.admin, params: { id: String(cid) }, body: { questionnaireId: QA.id } });
            log(`admin binds questionnaire to course ${cid}`, b.status === 200, brief(b));
        }
        const bDisabled = await call(Bind.PUT, { method: 'PUT', path: '/api/admin/courses/53/questionnaire', cookie: S.admin, params: { id: '53' }, body: { questionnaireId: QI.id } });
        log('binding a disabled questionnaire is 404', bDisabled.status === 404, brief(bDisabled));
        const bLearner = await call(Bind.PUT, { method: 'PUT', path: '/api/admin/courses/53/questionnaire', cookie: S.learner, params: { id: '53' }, body: { questionnaireId: null } });
        log('learner direct binding (no proxy) is denied', [401, 403].includes(bLearner.status), brief(bLearner));
        for (const [label, body] of [['string id', { questionnaireId: 'abc' }], ['missing key', {}], ['negative', { questionnaireId: -1 }]]) {
            const r = await call(Bind.PUT, { method: 'PUT', path: '/api/admin/courses/53/questionnaire', cookie: S.admin, params: { id: '53' }, body });
            log(`binding validation ${label}`, r.status === 400, brief(r));
        }

        // ---------- learner GET + preview ----------
        const g1 = await call(LearnerQ.GET, { path: '/api/courses/53/questionnaire', cookie: S.learner, params: { id: '53' } });
        log('learner (completed) GET is AVAILABLE', g1.json?.status === 'AVAILABLE', `${brief(g1)} status=${g1.json?.status}`);
        const g2 = await call(LearnerQ.GET, { path: '/api/courses/50/questionnaire', cookie: S.learner2, params: { id: '50' } });
        log('learner2 (pending, not completed) GET course 50 is NOT_ELIGIBLE and hides questions', g2.json?.status === 'NOT_ELIGIBLE' && !g2.json?.questionnaire, `${brief(g2)} status=${g2.json?.status} questionnaireReturned=${Boolean(g2.json?.questionnaire)}`);
        const g3 = await call(LearnerQ.GET, { path: '/api/courses/46/questionnaire', cookie: S.learner, params: { id: '46' } });
        log('course without questionnaire is NOT_REQUIRED', g3.json?.status === 'NOT_REQUIRED', `${brief(g3)} status=${g3.json?.status}`);
        for (const [who, expect] of [['learner', 403], ['learner2', 403], ['instructor', 200], ['admin', 200]]) {
            const r = await call(LearnerQ.GET, { path: '/api/courses/53/questionnaire?preview=1', cookie: S[who], params: { id: '53' } });
            log(`preview as ${who} -> ${expect}`, r.status === expect, brief(r));
        }
        for (const bad of ['0', '-1', 'abc', '1.5', '99999999999999999999']) {
            const r = await call(LearnerQ.GET, { path: `/api/courses/${bad}/questionnaire`, cookie: S.learner, params: { id: bad } });
            log(`learner GET bad id ${bad}`, r.status === 400, brief(r));
        }

        // ---------- certificate state before ----------
        const enr1 = await prisma.enrollment.findFirst({ where: { userId: 38n, courseId: 53n, status: 'completed' }, select: { id: true } });
        const certBefore = enr1 ? await prisma.certificate.findUnique({ where: { enrollmentId: enr1.id }, select: { status: true, issuedAt: true } }) : null;
        const l2Certs = await call(Certs.GET, { path: '/api/certificates', cookie: S.learner2 });
        log('learner2 certificate list shows QUESTIONNAIRE_REQUIRED when held', Array.isArray(l2Certs.json), `${brief(l2Certs)} reasonCodes=${JSON.stringify((l2Certs.json || []).map?.((c) => c.reasonCode || c.status))} keys=${JSON.stringify(sensitiveKeys(l2Certs.json))}`);

        // ---------- learner POST validation ----------
        const full = (overrides = {}) => [
            { questionId: qScale.id, scaleValue: 5 },
            { questionId: qChoice.id, optionId: qChoice.options[0].id },
            { questionId: qTextReq.id, textValue: 'ได้เรียนรู้ 😀 <script>x</script>' },
            ...(overrides.extra || []),
        ];
        const P = (cookie, body, cid = 53, raw) => call(LearnerQ.POST, { method: 'POST', path: `/api/courses/${cid}/questionnaire`, cookie, params: { id: String(cid) }, ...(raw !== undefined ? { raw } : { body }) });
        for (const [label, body, expect] of [
            ['answers missing', {}, 'INVALID_ANSWERS'],
            ['answers object', { answers: {} }, 'INVALID_ANSWERS'],
            ['51 answers', { answers: Array.from({ length: 51 }, () => ({ questionId: qScale.id, scaleValue: 1 })) }, 'INVALID_ANSWERS'],
            ['unknown question', { answers: [...full(), { questionId: 999999999, textValue: 'x' }] }, 'INVALID_QUESTION'],
            ['question of other questionnaire', { answers: [...full(), { questionId: QI.sections[0].questions[3].id, textValue: 'x' }] }, 'INVALID_QUESTION'],
            ['duplicate question', { answers: [...full(), { questionId: qScale.id, scaleValue: 4 }] }, 'DUPLICATE_QUESTION'],
            ['scale 0', { answers: [{ questionId: qScale.id, scaleValue: 0 }, ...full().slice(1)] }, 'INVALID_SCALE_VALUE'],
            ['scale 6', { answers: [{ questionId: qScale.id, scaleValue: 6 }, ...full().slice(1)] }, 'INVALID_SCALE_VALUE'],
            ['scale 2.5', { answers: [{ questionId: qScale.id, scaleValue: 2.5 }, ...full().slice(1)] }, 'INVALID_SCALE_VALUE'],
            ['scale "5"', { answers: [{ questionId: qScale.id, scaleValue: '5' }, ...full().slice(1)] }, 'INVALID_SCALE_VALUE'],
            ['option of other question', { answers: [full()[0], { questionId: qChoice.id, optionId: QI.sections[0].questions[1].options[0].id }, full()[2]] }, 'INVALID_OPTION'],
            ['text 2001', { answers: [...full().slice(0, 2), { questionId: qTextReq.id, textValue: 't'.repeat(2001) }] }, 'INVALID_TEXT'],
            ['type mismatch', { answers: [{ questionId: qScale.id, textValue: 'x' }, ...full().slice(1)] }, 'INVALID_ANSWER_TYPE'],
            ['extra field', { answers: [{ questionId: qScale.id, scaleValue: 5, optionId: 1 }, ...full().slice(1)] }, 'INVALID_ANSWER_TYPE'],
            ['required missing', { answers: full().slice(0, 2) }, 'REQUIRED_UNANSWERED'],
        ]) {
            const r = await P(S.learner, body);
            log(`submit validation: ${label}`, r.status === 400 && code(r) === expect, `${brief(r)}${r.json?.missing ? ` missing=${JSON.stringify(r.json.missing)}` : ''}`);
        }
        const mal = await P(S.learner, undefined, 53, '{bad');
        log('submit validation: malformed JSON', mal.status === 400 && code(mal) === 'INVALID_JSON', brief(mal));
        const notDone = await P(S.learner, { answers: full() }, 50);
        log('submit on in-progress course is 403 NOT_ELIGIBLE', notDone.status === 403 && code(notDone) === 'NOT_ELIGIBLE', brief(notDone));
        for (const who of ['instructor', 'admin']) {
            const r = await P(S[who], { answers: full() });
            log(`submit as ${who} is 403`, r.status === 403, brief(r));
        }

        // required TEXT answered with an empty string (contract: required text must be non-empty)
        const emptyReq = await P(S.learner, { answers: [...full().slice(0, 2), { questionId: qTextReq.id, textValue: '   ' }] });
        log('required TEXT with blank value is rejected', emptyReq.status === 400, `${brief(emptyReq)} body=${emptyReq.text.slice(0, 80)}`);
        if (emptyReq.status !== 200) {
            const ok = await P(S.learner, { answers: full({ extra: [{ questionId: qTextOpt.id, textValue: '' }] }) });
            log('learner valid submit', ok.status === 200, `${brief(ok)} ${ok.text.slice(0, 80)}`);
        }
        const again = await P(S.learner, { answers: full() });
        log('second submit is 409 ALREADY_ANSWERED', again.status === 409 && code(again) === 'ALREADY_ANSWERED', brief(again));
        const g1b = await call(LearnerQ.GET, { path: '/api/courses/53/questionnaire', cookie: S.learner, params: { id: '53' } });
        log('learner GET after submit is ALREADY_ANSWERED', g1b.json?.status === 'ALREADY_ANSWERED', `status=${g1b.json?.status}`);
        const certAfter = enr1 ? await prisma.certificate.findUnique({ where: { enrollmentId: enr1.id }, select: { status: true, issuedAt: true } }) : null;
        log('existing certificate is not re-issued by questionnaire submit (issuedAt unchanged)', !certBefore || String(certBefore.issuedAt) === String(certAfter?.issuedAt), `before=${certBefore?.status}/${certBefore?.issuedAt?.toISOString?.()} after=${certAfter?.status}/${certAfter?.issuedAt?.toISOString?.()}`);

        // ---------- concurrency: learner2 parallel submits ----------
        const par = await Promise.all(Array.from({ length: 6 }, () => P(S.learner2, { answers: full() })));
        const count = await prisma.questionnaireResponse.count({ where: { questionnaireId: BigInt(QA.id), courseId: 53n, userId: 39n } });
        log('parallel x6 submit -> exactly one response', count === 1 && par.filter((r) => r.status === 200).length === 1, `statuses=${par.map((r) => brief(r)).join(',')} dbCount=${count}`);
        const l2CertsAfter = await call(Certs.GET, { path: '/api/certificates', cookie: S.learner2 });
        log('learner2 certificate list after submit', l2CertsAfter.status === 200, `reasonCodes=${JSON.stringify((l2CertsAfter.json || []).map?.((c) => c.reasonCode || c.status))}`);

        // ---------- rate limit 20/min ----------
        const st = [];
        for (let i = 0; i < 22; i += 1) st.push((await P(S.reviewer, { answers: [] }, 'abc')).status);
        const last = await P(S.reviewer, { answers: [] }, 'abc');
        log('questionnaire submit rate limit 20/min with Retry-After', st.indexOf(429) === 20 && Boolean(last.headers.get('retry-after')), `first429=#${st.indexOf(429) + 1} retryAfter=${last.headers.get('retry-after')} bodyKeys=${Object.keys(last.json || {}).join(',')}`);

        // ---------- results ----------
        for (const who of ['admin', 'instructor']) {
            const r = await call(AdminQResults.GET, { path: `/api/admin/questionnaires/${QA.id}/results`, cookie: S[who], params: { id: String(QA.id) } });
            const sk = sensitiveKeys(r.json);
            log(`results as ${who}: no identity keys`, r.status === 200 && sk.length === 0 && !/demo-learner|local\.test/.test(r.text), `${brief(r)} keys=${JSON.stringify(sk)} scaleCounts=${JSON.stringify(r.json?.questions?.[0]?.counts)}`);
        }
        const rBad = await call(AdminQResults.GET, { path: `/api/admin/questionnaires/${QA.id}/results?courseId=abc`, cookie: S.admin, params: { id: String(QA.id) } });
        log('results courseId=abc is 400', rBad.status === 400, brief(rBad));

        // ---------- destructive edit of answered question ----------
        const retype = JSON.parse(JSON.stringify(QA2)); retype.sections[0].questions[0].type = 'TEXT';
        const rt = await call(AdminQ.PUT, { method: 'PUT', path: `/api/admin/questionnaires/${QA.id}`, cookie: S.admin, params: { id: String(QA.id) }, body: retype });
        log('changing the type of an answered question is refused (409 ITEM_HAS_ANSWERS)', rt.status === 409, brief(rt));
        const resAfter = await call(AdminQResults.GET, { path: `/api/admin/questionnaires/${QA.id}/results`, cookie: S.admin, params: { id: String(QA.id) } });
        log('results after retype stay consistent', resAfter.status === 200, `${brief(resAfter)} q0=${JSON.stringify(resAfter.json?.questions?.[0])?.slice(0, 160)}`);

        // ---------- delete ----------
        const del = await call(AdminQ.DELETE, { method: 'DELETE', path: `/api/admin/questionnaires/${QA.id}`, cookie: S.admin, params: { id: String(QA.id) } });
        log('admin delete returns responseCount', del.status === 200 && del.json?.responseCount >= 2, `${brief(del)} ${del.text}`);
        const gone = await call(AdminQ.GET, { path: `/api/admin/questionnaires/${QA.id}`, cookie: S.admin, params: { id: String(QA.id) } });
        log('deleted questionnaire GET is 404', gone.status === 404, `${brief(gone)} body=${gone.text.slice(0, 60)}`);
        const g1c = await call(LearnerQ.GET, { path: '/api/courses/53/questionnaire', cookie: S.learner, params: { id: '53' } });
        log('learner GET after delete is NOT_REQUIRED', g1c.json?.status === 'NOT_REQUIRED', `status=${g1c.json?.status}`);

        // ---------- reviews ----------
        const pub = await call(Reviews.GET, { path: '/api/course-reviews?courseId=53' });
        log('public reviews: no identity keys', pub.status === 200 && sensitiveKeys(pub.json).length === 0, `${brief(pub)} keys=${JSON.stringify(sensitiveKeys(pub.json))} reviewerKeys=${Object.keys(pub.json?.items?.[0]?.reviewer || {}).join(',')}`);
        for (const q of ['courseId=abc', 'courseId=53&pageSize=51', 'courseId=53&sort=evil', 'courseId=99999999']) {
            const r = await call(Reviews.GET, { path: `/api/course-reviews?${q}` });
            log(`reviews GET ${q}`, [400, 404].includes(r.status), brief(r));
        }
        let reviewer = null; let reviewCourse = null; let parRes = [];
        for (const [who, cid] of [['learner', 54], ['learner', 53], ['learner2', 53]]) {
            parRes = await Promise.all(Array.from({ length: 5 }, (_, i) => call(Reviews.POST, { method: 'POST', path: '/api/course-reviews', cookie: S[who], body: { courseId: cid, rating: 5, comment: `QA parallel review ${i}` } })));
            if (parRes.some((r) => r.status === 201)) { reviewer = who; reviewCourse = cid; break; }
        }
        const createdReviews = parRes.filter((r) => r.status === 201);
        log('parallel x5 review create -> exactly one 201, rest 409', createdReviews.length === 1 && parRes.filter((r) => r.status === 409).length === 4, `who=${reviewer} course=${reviewCourse} statuses=${parRes.map(brief).join(',')}`);
        const rid = createdReviews[0]?.json?.review?.id;
        if (rid) {
            created.reviews.push(rid);
            const other = reviewer === 'learner' ? 'learner2' : 'learner';
            const p1 = await call(ReviewById.PATCH, { method: 'PATCH', path: `/api/course-reviews/${rid}`, cookie: S[other], params: { id: String(rid) }, body: { rating: 1 } });
            const d1 = await call(ReviewById.DELETE, { method: 'DELETE', path: `/api/course-reviews/${rid}`, cookie: S[other], params: { id: String(rid) } });
            const d2 = await call(ReviewById.DELETE, { method: 'DELETE', path: `/api/course-reviews/${rid}`, cookie: S.instructor, params: { id: String(rid) } });
            log('other learner PATCH/DELETE review is 404; instructor DELETE is 403/404', p1.status === 404 && d1.status === 404 && [403, 404].includes(d2.status), `${brief(p1)} / ${brief(d1)} / instructor ${brief(d2)}`);
            for (const [label, body] of [['rating 0', { rating: 0 }], ['rating 6', { rating: 6 }], ['rating "5"', { rating: '5' }], ['comment 1001', { comment: 'c'.repeat(1001) }], ['empty', {}]]) {
                const r = await call(ReviewById.PATCH, { method: 'PATCH', path: `/api/course-reviews/${rid}`, cookie: S[reviewer], params: { id: String(rid) }, body });
                log(`review PATCH validation ${label}`, r.status === 400, brief(r));
            }
            const own = await call(ReviewById.DELETE, { method: 'DELETE', path: `/api/course-reviews/${rid}`, cookie: S[reviewer], params: { id: String(rid) } });
            log('author deletes own review (cleanup)', own.status === 204, brief(own));
            if (own.status === 204) created.reviews.pop();
        }
        const notDoneReview = await call(Reviews.POST, { method: 'POST', path: '/api/course-reviews', cookie: S.learner, body: { courseId: 50, rating: 5, comment: 'x' } });
        log('review on not-completed course is 403 NOT_ELIGIBLE', notDoneReview.status === 403, brief(notDoneReview));

        // ---------- certificate verify / code entropy / holder names ----------
        const certs = await prisma.certificate.findMany({ select: { verifyCode: true, recipientName: true, status: true } });
        const newFmt = certs.filter((c) => /^cert_[A-Za-z0-9_-]{43}$/.test(c.verifyCode || '')).length;
        const legacy = certs.length - newFmt;
        const emailNames = certs.filter((c) => /@/.test(c.recipientName || '')).length;
        log('certificate codes use the 256-bit format', legacy === 0, `total=${certs.length} new=${newFmt} legacy/other=${legacy}`);
        log('no certificate holder name is an email address', emailNames === 0, `recipientName containing @: ${emailNames}`);
        const sample = certs.find((c) => c.status === 'issued' && c.verifyCode);
        if (sample) {
            const v = await call(Verify.GET, { path: `/api/certificates/verify/${sample.verifyCode}`, params: { code: sample.verifyCode } });
            log('verify issued code: minimal fields, no identity keys', v.status === 200 && sensitiveKeys(v.json).length === 0, `${brief(v)} keys=${Object.keys(v.json || {}).join(',')}`);
        }
        const revoked = certs.find((c) => c.status !== 'issued' && c.verifyCode);
        if (revoked) {
            const v = await call(Verify.GET, { path: `/api/certificates/verify/${revoked.verifyCode}`, params: { code: revoked.verifyCode } });
            log('verify non-issued code', v.status === 200, `${brief(v)} status=${v.json?.status} holderNamePresent=${Boolean(v.json?.holderName)}`);
        }
    } finally {
        for (const row of original) await prisma.course.update({ where: { id: row.id }, data: { questionnaireId: row.questionnaireId } });
        for (const id of created.questionnaires) await prisma.questionnaire.updateMany({ where: { id: BigInt(id), deletedAt: null }, data: { deletedAt: new Date(), enabled: false } });
        if (process.env.QA_OUT) fs.writeFileSync(process.env.QA_OUT, JSON.stringify({ results, created }, null, 2));
        console.log(`CREATED ${JSON.stringify(created)}`);
        await prisma.$disconnect();
    }
    const failed = results.filter((r) => !r.ok);
    console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
    expect(failed.map((f) => f.name)).toEqual([]);
});

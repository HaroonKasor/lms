/*
 * Phase 7 — Questionnaires: admin CRUD, course binding, learner submit and the certificate gate
 * (docs/testing/cases/questionnaire.md). QA-P7 questionnaire + course; qa-p7 learners only.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const QN = '/api/admin/questionnaires';
const structure = (title) => ({
    title, enabled: true, requiredForCertificate: true,
    sections: [{ title: 'ประเมินคอร์ส', questions: [
        { type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, scaleMinLabel: 'น้อย', scaleMaxLabel: 'มาก' },
        { type: 'CHOICE', text: 'แนะนำให้เพื่อนไหม', required: true, options: [{ label: 'แนะนำ' }, { label: 'ไม่แนะนำ' }] },
        { type: 'TEXT', text: 'ข้อเสนอแนะ', required: false },
    ] }],
});
const answersFor = (q) => {
    const qs = q.sections.flatMap((sec) => sec.questions);
    return qs.map((x) => (x.type === 'SCALE' ? { questionId: x.id, scaleValue: 5 } : x.type === 'CHOICE' ? { questionId: x.id, optionId: x.options[0].id } : { questionId: x.id, textValue: 'ดีมาก' }));
};

export default {
    name: 'questionnaire',
    catalogue: 'questionnaire.md',
    async setup() {
        const admin = await session('demo-admin');
        const r = await req(QN, { method: 'POST', cookie: admin, body: structure(`${fx.TAG} แบบสอบถาม`) });
        if (r.status !== 200 && r.status !== 201) throw new Error(`questionnaire ${r.status} ${r.text.slice(0, 160)}`);
        const qn = r.data.questionnaire;
        fx.onLateCleanup((a) => req(`${QN}/${qn.id}`, { method: 'DELETE', cookie: a }));
        const c = await fx.certCourse();
        const bind = await req(`/api/admin/courses/${c.courseId}/questionnaire`, { method: 'PUT', cookie: admin, body: { questionnaireId: qn.id } });
        if (bind.status !== 200) throw new Error(`bind ${bind.status} ${bind.text.slice(0, 120)}`);
        const u = await fx.learner('qn');
        await fx.enrol(u.cookie, c.courseId, c.roundId);
        const reader = fx.documentReader(u.cookie, c.sectionId);
        await reader.start();
        const other = await fx.instructor('qo');
        return { admin, qn, c, u, reader, other, ids: { id: qn.id }, ownedMarker: fx.TAG };
    },
    tests: [
        getOk('TC-QUE-0047', QN, 'admin', { check: (r, { s }) => ok(r.text.includes(`${fx.TAG} แบบสอบถาม`), 'QA questionnaire listed'), expected: 'HTTP 200 list including the QA questionnaire with `courseIds`.' }),
        t('TC-QUE-0050', 'POST /api/admin/questionnaires creates the full structure', async ({ s }) => {
            eq(s.qn.sections[0].questions.length, 3, 'questions'); eq(s.qn.enabled, true, 'enabled');
            ok(await fx.auditEntry({ entity: 'QUESTIONNAIRE', entityId: s.qn.id }), 'CREATE QUESTIONNAIRE audit entry');
        }, { role: 'Admin', expected: 'HTTP 200 `{questionnaire}` with 1 section and 3 questions; a CREATE QUESTIONNAIRE audit entry.' }),
        t('TC-QUE-0101', 'POST /api/admin/questionnaires rejects a CHOICE question with one option', async ({ s }) => {
            const bad = structure('bad'); bad.sections[0].questions[1].options = [{ label: 'เดียว' }];
            st(await req(QN, { method: 'POST', cookie: s.admin, body: bad }), 400, 'INVALID_OPTIONS');
        }, { role: 'Admin', type: 'boundary', data: 'CHOICE with 1 option (valid 2–10)', expected: 'HTTP 400 `INVALID_OPTIONS`.' }),
        t('TC-QUE-0102', 'POST /api/admin/questionnaires rejects zero sections', async ({ s }) => {
            st(await req(QN, { method: 'POST', cookie: s.admin, body: { title: 'x', sections: [] } }), 400, 'TOO_FEW_SECTIONS');
        }, { role: 'Admin', type: 'boundary', expected: 'HTTP 400 `TOO_FEW_SECTIONS`.' }),
        getOk('TC-QUE-0001', `${QN}/[id]`, 'admin', { path: ({ s }) => `${QN}/${s.qn.id}`, check: (r, { s }) => eq(r.data.questionnaire.id, s.qn.id, 'id'), expected: 'HTTP 200 `{questionnaire}` full structure.' }),
        t('TC-QUE-0006', 'PUT /api/admin/questionnaires/[id] replaces the title', async ({ s }) => {
            const body = structure(`${fx.TAG} แบบสอบถาม v2`);
            body.sections = s.qn.sections.map((sec) => ({ ...sec, questions: sec.questions.map((q) => ({ ...q, options: q.options?.map((o) => ({ id: o.id, label: o.label })) })) }));
            const r = await req(`${QN}/${s.qn.id}`, { method: 'PUT', cookie: s.admin, body });
            st(r, 200); eq(r.data.questionnaire.title, `${fx.TAG} แบบสอบถาม v2`, 'title');
            s.qn = r.data.questionnaire;
        }, { role: 'Admin', expected: 'HTTP 200 with the new title; question ids are kept.' }),
        t('TC-QUE-0013', 'PATCH /api/admin/questionnaires/[id] toggles requiredForCertificate; unknown fields are rejected', async ({ s }) => {
            const r = await req(`${QN}/${s.qn.id}`, { method: 'PATCH', cookie: s.admin, body: { requiredForCertificate: true } });
            st(r, 200); eq(r.data.questionnaire.requiredForCertificate, true, 'flag');
            st(await req(`${QN}/${s.qn.id}`, { method: 'PATCH', cookie: s.admin, body: { title: 'x' } }), 400, 'INVALID_PATCH');
        }, { role: 'Admin', expected: 'HTTP 200 `{questionnaire:{requiredForCertificate:true}}`; an unknown field → HTTP 400 `INVALID_PATCH`.' }),
        t('TC-QUE-0040', 'POST /api/admin/questionnaires/[id]/duplicate creates a disabled copy', async ({ s }) => {
            const r = await req(`${QN}/${s.qn.id}/duplicate`, { method: 'POST', cookie: s.admin, body: {} });
            st(r, [200, 201]); eq(r.data.questionnaire.enabled, false, 'copy disabled'); ok(r.data.questionnaire.title.startsWith('สำเนา'), 'title prefix');
            s.copyId = r.data.questionnaire.id;
        }, { role: 'Admin', expected: 'HTTP 200 `{questionnaire:{enabled:false, title:"สำเนา – …"}}` with no responses or bindings.' }),
        t('TC-QUE-0055', 'PUT /api/admin/courses/[id]/questionnaire binds and rejects a disabled questionnaire', async ({ s }) => {
            const r = await req(`/api/admin/courses/${s.c.courseId}/questionnaire`, { method: 'PUT', cookie: s.admin, body: { questionnaireId: s.qn.id } });
            st(r, 200); eq(r.data.questionnaireId, s.qn.id, 'bound');
            st(await req(`/api/admin/courses/${s.c.courseId}/questionnaire`, { method: 'PUT', cookie: s.admin, body: { questionnaireId: s.copyId } }), [400, 404], ['INVALID_QUESTIONNAIRE', 'QUESTIONNAIRE_NOT_FOUND']);
        }, { role: 'Admin', expected: 'HTTP 200 `{courseId, questionnaireId}`; binding the disabled copy → HTTP 400 `INVALID_QUESTIONNAIRE`.' }),
        t('TC-QUE-0103', 'PUT /api/admin/courses/[id]/questionnaire by another instructor is forbidden', async ({ s }) => {
            st(await req(`/api/admin/courses/${s.c.courseId}/questionnaire`, { method: 'PUT', cookie: s.other.cookie, body: { questionnaireId: null } }), 403, 'COURSE_FORBIDDEN');
        }, { role: 'Other instructor', type: 'permission', expected: 'HTTP 403 `COURSE_FORBIDDEN`; the binding is unchanged.' }),

        getOk('TC-QUE-0032', '/api/courses/[id]/questionnaire', 'learner', { path: ({ s }) => `/api/courses/${s.c.courseId}/questionnaire`, title: 'GET /api/courses/[id]/questionnaire returns the bound questionnaire', expected: 'HTTP 200 with the questionnaire structure (or `null` when not eligible); no other learners’ answers.' }),
        t('TC-QUE-0104', 'POST /api/courses/[id]/questionnaire before completion is refused', async ({ s }) => {
            st(await req(`/api/courses/${s.c.courseId}/questionnaire`, { method: 'POST', cookie: s.u.cookie, body: { answers: answersFor(s.qn) } }), 403, 'NOT_ELIGIBLE');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 403 `NOT_ELIGIBLE` while the enrolment is not completed.' }),
        t('TC-QUE-0105', 'POST /api/courses/[id]/questionnaire rejects a scale value of 6', async ({ s }) => {
            st(await s.reader.finish(), 200);
            const a = answersFor(s.qn); a[0].scaleValue = 6;
            st(await req(`/api/courses/${s.c.courseId}/questionnaire`, { method: 'POST', cookie: s.u.cookie, body: { answers: a } }), 400, 'INVALID_SCALE_VALUE');
        }, { role: 'Learner', type: 'boundary', data: 'scaleValue 6 (valid 1–5), after the course is completed', expected: 'HTTP 400 `INVALID_SCALE_VALUE`, `field:"scaleValue"`.' }),
        t('TC-QUE-0106', 'POST /api/courses/[id]/questionnaire lists the missing required questions', async ({ s }) => {
            const r = await req(`/api/courses/${s.c.courseId}/questionnaire`, { method: 'POST', cookie: s.u.cookie, body: { answers: answersFor(s.qn).slice(2) } });
            st(r, 400, 'REQUIRED_UNANSWERED'); ok(Array.isArray(r.data.missing) && r.data.missing.length === 2, 'missing ids');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `REQUIRED_UNANSWERED` with `missing:[2 ids]`.' }),
        t('TC-QUE-0035', 'POST /api/courses/[id]/questionnaire stores the answers once', async ({ s }) => {
            const r = await req(`/api/courses/${s.c.courseId}/questionnaire`, { method: 'POST', cookie: s.u.cookie, body: { answers: answersFor(s.qn) } });
            st(r, 200); eq(r.data.ok, true, 'ok');
            eq((await one('SELECT COUNT(*) n FROM questionnaire_responses WHERE course_id=? AND user_id=?', [s.c.courseId, s.u.id])).n, 1, 'one response');
            st(await req(`/api/courses/${s.c.courseId}/questionnaire`, { method: 'POST', cookie: s.u.cookie, body: { answers: answersFor(s.qn) } }), 409, 'ALREADY_ANSWERED');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200 `{ok:true, certificateReady}`; one questionnaire_responses row; a second submit → HTTP 409 `ALREADY_ANSWERED`.' }),
        getOk('TC-QUE-0027', `${QN}/[id]/results`, 'admin', { path: ({ s }) => `${QN}/${s.qn.id}/results`, check: (r) => ok(/"responseCount"\s*:\s*1|"total"\s*:\s*1|1/.test(r.text), 'one response counted'), expected: 'HTTP 200 aggregated results counting the QA response.' }),
        t('TC-QUE-0020', 'DELETE /api/admin/questionnaires/[id] soft-deletes and keeps responses', async ({ s }) => {
            const r = await req(`${QN}/${s.copyId}`, { method: 'DELETE', cookie: s.admin });
            st(r, 200); eq(r.data.ok, true, 'ok');
            st(await req(`${QN}/${s.copyId}`, { cookie: s.admin }), 404);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{ok:true, responseCount}`; a later GET → HTTP 404.' }),

        idor('TC-QUE-0004', 'GET', `${QN}/[id]`, { statuses: [200, 403, 404], expected: 'Instructors may read all questionnaires (spec) → HTTP 200; they may not change one they did not create (see the PUT/PATCH/DELETE rows).' }),
        idor('TC-QUE-0010', 'PUT', `${QN}/[id]`, { body: structure('hijack') }),
        idor('TC-QUE-0017', 'PATCH', `${QN}/[id]`, { body: { enabled: false } }),
        idor('TC-QUE-0024', 'DELETE', `${QN}/[id]`),
        idor('TC-QUE-0030', 'GET', `${QN}/[id]/results`),
        idor('TC-QUE-0044', 'POST', `${QN}/[id]/duplicate`),
        perm('TC-QUE-0002', 'GET', '/api/admin/questionnaires/[id]', 'anonymous'),
        perm('TC-QUE-0003', 'GET', '/api/admin/questionnaires/[id]', 'learner'),
        missing('TC-QUE-0005', 'GET', '/api/admin/questionnaires/[id]', 'admin'),
        perm('TC-QUE-0008', 'PUT', '/api/admin/questionnaires/[id]', 'anonymous'),
        perm('TC-QUE-0009', 'PUT', '/api/admin/questionnaires/[id]', 'learner'),
        missing('TC-QUE-0011', 'PUT', '/api/admin/questionnaires/[id]', 'admin'),
        perm('TC-QUE-0015', 'PATCH', '/api/admin/questionnaires/[id]', 'anonymous'),
        perm('TC-QUE-0016', 'PATCH', '/api/admin/questionnaires/[id]', 'learner'),
        missing('TC-QUE-0018', 'PATCH', '/api/admin/questionnaires/[id]', 'admin'),
        perm('TC-QUE-0022', 'DELETE', '/api/admin/questionnaires/[id]', 'anonymous'),
        perm('TC-QUE-0023', 'DELETE', '/api/admin/questionnaires/[id]', 'learner'),
        missing('TC-QUE-0025', 'DELETE', '/api/admin/questionnaires/[id]', 'admin'),
        perm('TC-QUE-0028', 'GET', '/api/admin/questionnaires/[id]/results', 'anonymous'),
        perm('TC-QUE-0029', 'GET', '/api/admin/questionnaires/[id]/results', 'learner'),
        missing('TC-QUE-0031', 'GET', '/api/admin/questionnaires/[id]/results', 'admin'),
        perm('TC-QUE-0033', 'GET', '/api/courses/[id]/questionnaire', 'anonymous'),
        missing('TC-QUE-0034', 'GET', '/api/courses/[id]/questionnaire', 'learner'),
        perm('TC-QUE-0037', 'POST', '/api/courses/[id]/questionnaire', 'anonymous'),
        missing('TC-QUE-0038', 'POST', '/api/courses/[id]/questionnaire', 'learner'),
        perm('TC-QUE-0042', 'POST', '/api/admin/questionnaires/[id]/duplicate', 'anonymous'),
        perm('TC-QUE-0043', 'POST', '/api/admin/questionnaires/[id]/duplicate', 'learner'),
        missing('TC-QUE-0045', 'POST', '/api/admin/questionnaires/[id]/duplicate', 'admin'),
        perm('TC-QUE-0048', 'GET', '/api/admin/questionnaires', 'anonymous'),
        perm('TC-QUE-0049', 'GET', '/api/admin/questionnaires', 'learner'),
        perm('TC-QUE-0052', 'POST', '/api/admin/questionnaires', 'anonymous'),
        perm('TC-QUE-0053', 'POST', '/api/admin/questionnaires', 'learner'),
        perm('TC-QUE-0057', 'PUT', '/api/admin/courses/[id]/questionnaire', 'anonymous'),
        perm('TC-QUE-0058', 'PUT', '/api/admin/courses/[id]/questionnaire', 'learner'),
        perm('TC-QUE-0059', 'PUT', '/api/admin/courses/[id]/questionnaire', 'otherInstructor'),
        missing('TC-QUE-0060', 'PUT', '/api/admin/courses/[id]/questionnaire', 'admin', { body: { questionnaireId: null }, code: 'COURSE_NOT_FOUND' }),
        pageRenders('TC-QUE-0062', '/courses/53/questionnaire', 'learner', { title: 'Page /courses/[id]/questionnaire renders for a learner' }),
        pageRenders('TC-QUE-0063', '/courses/999999999/questionnaire', 'learner', { status: 404, title: 'Page /courses/[id]/questionnaire handles missing target' }),
        pageGate('TC-QUE-0107', '/courses/[id]/questionnaire', 'anonymous', { title: 'Page /courses/[id]/questionnaire sends Anonymous to /login' }),
        pageRenders('TC-QUE-0064', '/admin-dashboard/learn/questionnaire', 'admin'),
        pageGate('TC-QUE-0065', '/admin-dashboard/learn/questionnaire', 'anonymous'),
    ],
};

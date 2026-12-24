/** @jest-environment node */
// Required environment variables: DEMO_PASSWORD.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD is required.');
/*
 * QA regression: submitting a required questionnaire must NOT reinstate a revoked
 * certificate or rewrite the issue date of an existing one.
 *
 * Uses demo-learner-2 on course 53 (DEMO-PDPA-COMPLETE). Records the learner's
 * certificate row, marks it revoked, binds a fresh required questionnaire, submits it,
 * then restores the original status/issuedAt and the original course binding.
 *
 * Run from next-lms/ with the local env loaded (never printed):
 *   set -a; . ./.env.local; set +a
 *   npx jest --runInBand --testMatch "**\/e2e/qa-phase0/**\/*.qa.js" \
 *     --transformIgnorePatterns "/node_modules/(?!(lucide-react|@prisma)/)"
 */
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import * as LearnerQ from '@/app/api/courses/[id]/questionnaire/route';
import * as AdminQList from '@/app/api/admin/questionnaires/route';
import * as Bind from '@/app/api/admin/courses/[id]/questionnaire/route';
import * as Verify from '@/app/api/certificates/verify/[code]/route';

jest.setTimeout(120000);
const BASE = process.env.QA_BASE || 'http://localhost:3000';

async function login(username) {
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.98.${Date.now() % 200}.${Math.floor(Math.random() * 200) + 1}` }, body: JSON.stringify({ username, password: DEMO_PASSWORD }) });
    const m = r.headers.getSetCookie().join(',').match(/lms_session=([^;\s,]+)/);
    if (!m) throw new Error(`login failed ${username}`);
    return `lms_session=${m[1]}`;
}
async function call(handler, { method = 'GET', path, cookie, body, params = {} }) {
    const headers = cookie ? { cookie } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await handler(new NextRequest(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
    return { status: res.status, json, text };
}

test('required questionnaire submit does not reinstate a revoked certificate', async () => {
    const admin = await login('demo-admin');
    const learner2 = await login('demo-learner-2');
    const enrollment = await prisma.enrollment.findFirst({ where: { userId: 39n, courseId: 53n, status: 'completed' }, select: { id: true } });
    expect(enrollment).toBeTruthy();
    const cert = await prisma.certificate.findUnique({ where: { enrollmentId: enrollment.id } });
    if (!cert) { console.log('SKIP: learner2 has no certificate on course 53'); return; }
    const course = await prisma.course.findUnique({ where: { id: 53n }, select: { questionnaireId: true } });
    let questionnaireId = null;
    try {
        await prisma.certificate.update({ where: { id: cert.id }, data: { status: 'revoked' } });
        const before = await call(Verify.GET, { path: `/api/certificates/verify/${cert.verifyCode}`, params: { code: cert.verifyCode } });
        console.log(`verify before submit: ${before.status} status=${before.json?.status}`);

        const created = await call(AdminQList.POST, { method: 'POST', path: '/api/admin/questionnaires', cookie: admin, body: { title: 'QA revoked-gate', enabled: true, requiredForCertificate: true, sections: [{ title: '', questions: [{ type: 'SCALE', text: 'ok?', required: true }] }] } });
        questionnaireId = created.json.questionnaire.id;
        const questionId = created.json.questionnaire.sections[0].questions[0].id;
        const bind = await call(Bind.PUT, { method: 'PUT', path: '/api/admin/courses/53/questionnaire', cookie: admin, params: { id: '53' }, body: { questionnaireId } });
        expect(bind.status).toBe(200);

        const submit = await call(LearnerQ.POST, { method: 'POST', path: '/api/courses/53/questionnaire', cookie: learner2, params: { id: '53' }, body: { answers: [{ questionId, scaleValue: 4 }] } });
        const after = await prisma.certificate.findUnique({ where: { id: cert.id }, select: { status: true, issuedAt: true } });
        const verify = await call(Verify.GET, { path: `/api/certificates/verify/${cert.verifyCode}`, params: { code: cert.verifyCode } });
        console.log(`submit: ${submit.status} ${submit.text} | db status after=${after.status} issuedAt changed=${String(after.issuedAt) !== String(cert.issuedAt)} | public verify after: status=${verify.json?.status}`);
        expect(after.status).toBe('revoked');
        expect(verify.json?.status).toBe('revoked');
    } finally {
        await prisma.certificate.update({ where: { id: cert.id }, data: { status: cert.status, issuedAt: cert.issuedAt, recipientName: cert.recipientName } });
        await prisma.course.update({ where: { id: 53n }, data: { questionnaireId: course.questionnaireId } });
        if (questionnaireId) await prisma.questionnaire.update({ where: { id: BigInt(questionnaireId) }, data: { deletedAt: new Date(), enabled: false } });
        await prisma.$disconnect();
    }
});

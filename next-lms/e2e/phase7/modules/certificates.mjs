/*
 * Phase 7 — Certificates (docs/testing/cases/certificates.md).
 * Certificates are issued to qa-p7 learners on QA-P7 courses (admin manual issue, and the
 * completion path). Verification is checked anonymously, as a public verifier would.
 */
import crypto from 'node:crypto';
import { t, ok, eq, st, perm, pageGate, pageRenders } from '../lib/harness.mjs';
import { req, session, one, randIp } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const unknownCode = () => `cert_${crypto.randomBytes(32).toString('base64url')}`;
async function issue(admin, userId, courseId, recipientName) {
    const r = await req('/api/certificates', { method: 'POST', cookie: admin, body: { userId, courseId, ...(recipientName ? { recipientName } : {}) } });
    if (r.status !== 200) throw new Error(`issue failed ${r.status} ${r.text.slice(0, 120)}`);
    return r;
}

export default {
    name: 'certificates',
    catalogue: 'certificates.md',
    async setup() {
        const admin = await session('demo-admin');
        const c = await fx.certCourse();
        const u = await fx.learner('ch');
        await fx.enrol(u.cookie, c.courseId, c.roundId);
        const issued = await issue(admin, u.id, c.courseId);
        const code = issued.data.certificate.verifyCode || issued.data.certificate.code;
        const other = await fx.learner('co');
        // Completion path, round-governed and auto-approved (P1 flow): start the reading window now.
        const done = await fx.learner('cd');
        await fx.enrol(done.cookie, c.courseId, c.roundId);
        const enr = await one('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [done.id, c.courseId]);
        const reader = fx.documentReader(done.cookie, c.sectionId);
        await reader.start();
        return { admin, c, u, code, issued, other, done, reader, doneEnrollmentId: enr.id };
    },
    tests: [
        perm('TC-CERT-0002', 'GET', '/api/certificates/[code]/render-data', 'anonymous'),
        perm('TC-CERT-0005', 'GET', '/api/certificates/[code]/pdf', 'anonymous'),
        perm('TC-CERT-0010', 'GET', '/api/certificates', 'anonymous'),
        perm('TC-CERT-0013', 'POST', '/api/certificates', 'anonymous'),
        perm('TC-CERT-0102', 'POST', '/api/certificates', 'learner'),

        t('TC-CERT-0011', 'POST /api/certificates (admin) issues a certificate for an enrolment and notifies the learner', async ({ s }) => {
            const r = s.issued;
            eq(r.data?.success, true, 'success'); eq(r.data?.certificate?.status, 'issued', 'status');
            ok(/^cert_[A-Za-z0-9_-]{40,}$/.test(s.code), `verify code format ${s.code?.slice(0, 8)}…`);
            const n = await req('/api/notifications', { cookie: s.u.cookie });
            ok((n.data?.items || []).some((x) => x.type === 'CERTIFICATE_ISSUED'), 'CERTIFICATE_ISSUED notification');
        }, { role: 'Admin', data: 'qa-p7 learner enrolled in a QA-P7 certificate course', expected: 'HTTP 200 `{success:true, certificate:{status:"issued", verifyCode:"cert_…"}}`; the learner gets a CERTIFICATE_ISSUED notification.' }),

        t('TC-CERT-0012', 'POST /api/certificates without userId/courseId is rejected', async ({ s }) => {
            const r = await req('/api/certificates', { method: 'POST', cookie: s.admin, body: {} });
            st(r, 400); eq(r.data?.error, 'userId and courseId required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "userId and courseId required" }`; nothing is written.' }),

        t('TC-CERT-0103', 'POST /api/certificates for a user with no enrolment in the course answers 404', async ({ s }) => {
            const r = await req('/api/certificates', { method: 'POST', cookie: s.admin, body: { userId: s.other.id, courseId: s.c.courseId } });
            st(r, 404); eq(r.data?.error, 'Enrollment not found', 'legacy error');
        }, { role: 'Admin', type: 'error', expected: 'HTTP 404 `{ "error": "Enrollment not found" }`; no certificate row.' }),

        t('TC-CERT-0009', 'GET /api/certificates lists the caller’s own certificates', async ({ s }) => {
            const r = await req('/api/certificates', { cookie: s.u.cookie });
            st(r, 200); ok(r.text.includes(s.code), 'own certificate listed');
            const r2 = await req('/api/certificates', { cookie: s.other.cookie });
            st(r2, 200); ok(!r2.text.includes(s.code), 'not listed for another learner');
        }, { role: 'Learner', expected: 'HTTP 200 listing the caller’s certificate; another learner’s list does not contain it.' }),

        t('TC-CERT-0104', 'GET /api/certificates?userId=<other> by a learner is forbidden', async ({ s }) => {
            st(await req(`/api/certificates?userId=${s.u.id}`, { cookie: s.other.cookie }), 403, 'FORBIDDEN');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `FORBIDDEN`.' }),

        t('TC-CERT-0001', 'GET /api/certificates/[code]/render-data returns escaped print data to the holder', async ({ s }) => {
            const r = await req(`/api/certificates/${s.code}/render-data`, { cookie: s.u.cookie });
            st(r, 200); ok(r.data?.recipient && r.data?.course && r.data?.verifyUrl, 'recipient, course, verifyUrl');
            ok(String(r.data.verifyUrl).includes(s.code), 'verifyUrl carries the code');
        }, { role: 'Learner', expected: 'HTTP 200 `{recipient, course, issuedAt, verifyUrl, code}` for the holder.' }),

        t('TC-CERT-0105', 'GET /api/certificates/[code]/render-data of another learner’s certificate is forbidden', async ({ s }) => {
            st(await req(`/api/certificates/${s.code}/render-data`, { cookie: s.other.cookie }), 403, 'FORBIDDEN');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `FORBIDDEN`; no holder data.' }),

        t('TC-CERT-0003', 'GET /api/certificates/[code]/render-data reports an unknown code', async ({ s }) => {
            st(await req(`/api/certificates/${unknownCode()}/render-data`, { cookie: s.u.cookie }), 404, 'NOT_FOUND');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 `NOT_FOUND`.' }),

        t('TC-CERT-0106', 'render-data HTML-escapes a recipient name containing markup', async ({ s }) => {
            const w = await fx.learner('cx');
            await fx.enrol(w.cookie, s.c.courseId, s.c.roundId);
            const r = await issue(s.admin, w.id, s.c.courseId, '<img src=x onerror=alert(1)>');
            const code = r.data.certificate.verifyCode;
            const d = await req(`/api/certificates/${code}/render-data`, { cookie: w.cookie });
            st(d, 200); ok(!d.data.recipient.includes('<img') && d.data.recipient.includes('&lt;img'), `escaped: ${d.data.recipient}`);
        }, { role: 'Learner', type: 'security', data: 'recipientName `<img src=x onerror=alert(1)>`', expected: 'HTTP 200; `recipient` is `&lt;img …&gt;` (escaped), never raw markup.' }),

        t('TC-CERT-0004', 'GET /api/certificates/[code]/pdf downloads a PDF for the holder', async ({ s }) => {
            const r = await req(`/api/certificates/${s.code}/pdf`, { cookie: s.u.cookie });
            if (r.status === 503) throw new Error('503 PDF_UNAVAILABLE: the dev server cannot launch Chromium for playwright-core (set CHROMIUM_PATH); see ENV-001');
            st(r, 200);
            eq(r.headers.get('content-type'), 'application/pdf', 'content-type');
            ok(r.buf.subarray(0, 5).toString() === '%PDF-', 'PDF magic');
            ok(/attachment; filename="certificate-/.test(r.headers.get('content-disposition') || ''), 'attachment filename');
        }, { role: 'Learner', expected: 'HTTP 200 `application/pdf`, body starts with `%PDF-`, `Content-Disposition: attachment`.' }),

        t('TC-CERT-0107', 'GET /api/certificates/[code]/pdf of another learner’s certificate is forbidden', async ({ s }) => {
            st(await req(`/api/certificates/${s.code}/pdf`, { cookie: s.other.cookie }), 403, 'FORBIDDEN');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `FORBIDDEN`.' }),

        t('TC-CERT-0006', 'GET /api/certificates/[code]/pdf reports an unknown code', async ({ s }) => {
            st(await req(`/api/certificates/${unknownCode()}/pdf`, { cookie: s.u.cookie }), 404, 'NOT_FOUND');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 `NOT_FOUND`.' }),

        t('TC-CERT-0007', 'GET /api/certificates/verify/[code] confirms a valid certificate to anyone', async ({ s }) => {
            const r = await req(`/api/certificates/verify/${s.code}`, { ip: randIp() });
            st(r, 200); eq(r.data?.status, 'valid', 'status'); eq(r.data?.type, 'course', 'type');
            ok(r.data?.holderName && r.data?.title, 'holder and title');
            ok(!/email|username|userId|enrollmentId/i.test(Object.keys(r.data).join(',')), 'no account identifiers');
        }, { role: 'Anonymous', expected: 'HTTP 200 `{status:"valid", type:"course", holderName, title, issuedAt}` and no account identifiers.' }),

        t('TC-CERT-0008', 'GET /api/certificates/verify/[code] reports an unknown code', async () => {
            st(await req(`/api/certificates/verify/${unknownCode()}`, { ip: randIp() }), 404, 'NOT_FOUND');
            st(await req('/api/certificates/verify/not-a-code', { ip: randIp() }), 404, 'NOT_FOUND');
        }, { role: 'Anonymous', type: 'error', expected: 'Well-formed unknown code and malformed code → HTTP 404 `NOT_FOUND`.' }),

        t('TC-CERT-0108', 'A purged holder’s certificate verifies as revoked without the name', async ({ s }) => {
            const w = await fx.learner('cp');
            await fx.enrol(w.cookie, s.c.courseId, s.c.roundId);
            const code = (await issue(s.admin, w.id, s.c.courseId)).data.certificate.verifyCode;
            st(await req(`/api/admin/users/${w.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            st(await req(`/api/admin/users/${w.id}/purge-now`, { method: 'POST', cookie: s.admin, body: { confirmText: w.email } }), 200);
            const r = await req(`/api/certificates/verify/${code}`, { ip: randIp() });
            st(r, 200); eq(r.data.status, 'revoked', 'status'); eq(r.data.holderName, null, 'holderName');
        }, { role: 'Anonymous', type: 'state transition', expected: 'After the holder is purged, verify answers HTTP 200 `status:"revoked"`, `holderName:null`.' }),

        t('TC-CERT-0109', 'GET /api/certificates/verify/[code] rate-limits the 31st lookup per IP', async () => {
            const ip = randIp(); let last;
            for (let i = 0; i < 31; i += 1) last = await req(`/api/certificates/verify/${unknownCode()}`, { ip });
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '31 well-formed codes from one IP (limit 30 / 10 min)', expected: 'The 31st lookup is HTTP 429 `RATE_LIMITED` with a positive `Retry-After` (code enumeration is throttled).' }),

        t('TC-CERT-0101', 'Completing an authored certificate course issues the certificate (completion path)', async ({ s }) => {
            const r = await s.reader.finish(31);
            st(r, 200); eq(r.data.course.completed, true, 'course completed');
            const cert = await one('SELECT status FROM certificates WHERE enrollment_id=?', [s.doneEnrollmentId]);
            eq(cert?.status, 'issued', 'certificate status');
        }, { role: 'Learner', type: 'state transition', bug: 'P7-BUG-004', data: 'QA course/round certificate:"issue", autoApproveCertificate:true; one document section read for 31 s', expected: 'Course completes and an `issued` certificate row exists for the enrolment.' }),

        pageRenders('TC-CERT-0015', '/verify-email', 'anonymous'),
        t('TC-CERT-0016', 'Page /verify/[code] shows a valid certificate to Anonymous', async ({ s }) => {
            const r = await req(`/verify/${s.code}`);
            st(r, 200); ok(r.text.includes(fx.TAG), 'course title on the page');
        }, { role: 'Anonymous', type: 'UI positive', expected: 'HTTP 200; the page shows the QA course title for the issued code.' }),
        pageRenders('TC-CERT-0017', `/verify/${unknownCode()}`, 'anonymous', { title: 'Page /verify/[code] handles an unknown code', text: ['ไม่พบ', 'not found', 'Not found'] }),
        pageRenders('TC-CERT-0018', '/verify', 'anonymous'),
        pageGate('TC-CERT-0019', '/certificates/[code]', 'anonymous', { title: 'Page /certificates/[code] sends Anonymous to /login' }),
        t('TC-CERT-0110', 'Page /certificates/[code] renders the holder’s certificate', async ({ s }) => {
            const r = await req(`/certificates/${s.code}`, { cookie: s.u.cookie });
            st(r, 200); ok(/<html/i.test(r.text), 'html');
        }, { role: 'Learner', type: 'UI positive', expected: 'HTTP 200 for the holder.' }),
        t('TC-CERT-0020', 'Page /certificates/[code] handles an unknown code', async ({ s }) => {
            const r = await req(`/certificates/${unknownCode()}`, { cookie: s.u.cookie });
            ok([200, 404].includes(r.status), `status ${r.status}`);
            ok(/ไม่พบ|not found|404/i.test(r.text), 'not-found message');
        }, { role: 'Learner', type: 'UI error', expected: 'A not-found state (HTTP 404 or a not-found message); no certificate data.' }),
        pageRenders('TC-CERT-0021', '/certificates', 'learner'),
        pageGate('TC-CERT-0022', '/certificates', 'anonymous'),
    ],
};

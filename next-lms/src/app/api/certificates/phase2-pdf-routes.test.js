/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { certificate: { findUnique: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/certificates/access', () => ({
    canAccessCertificate: jest.fn(),
    isHeldByQuestionnaire: jest.requireActual('@/lib/certificates/access').isHeldByQuestionnaire,
}));
jest.mock('@/lib/certificates/pdf-renderer', () => ({
    renderCertificatePdf: jest.fn(),
    getCertificateRenderData: jest.fn(),
    escapeHtml: jest.fn((value) => String(value).replace(/</g, '&lt;').replace(/>/g, '&gt;')),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { canAccessCertificate } from '@/lib/certificates/access';
import { renderCertificatePdf, getCertificateRenderData } from '@/lib/certificates/pdf-renderer';
import { GET as getPdf } from './[code]/pdf/route';
import { GET as getRenderData } from './[code]/render-data/route';

const cert = {
    id: 4, status: 'issued',
    enrollment: { userId: 7, courses: { createdById: 20, course_instructors: [{ userId: 30 }] } },
    learningPath: null,
};
const params = (code) => ({ params: Promise.resolve({ code }) });
const request = new Request('http://localhost/api/certificates/CERT-123');

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner' }, response: null });
    prisma.certificate.findUnique.mockResolvedValue(cert);
    canAccessCertificate.mockResolvedValue(true);
    renderCertificatePdf.mockResolvedValue(Buffer.from('pdf'));
    getCertificateRenderData.mockResolvedValue({
        recipient: '<Ada>', course: 'Course <X>', issuedAt: '2026-01-01T00:00:00.000Z',
        date: '1 January', hours: 2, verifyUrl: 'https://app.example.test/verify/CERT-123',
    });
});

test('PDF access allows the holder, admin, and course owner instructor but denies another learner or instructor', async () => {
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
    for (const session of [{ uid: 99, role: 'learner' }, { uid: 40, role: 'instructor' }]) {
        requireSession.mockResolvedValueOnce({ session, response: null });
        canAccessCertificate.mockResolvedValueOnce(false);
        expect((await getPdf(request, params('CERT-123'))).status).toBe(403);
    }
    requireSession.mockResolvedValueOnce({ session: { uid: 2, role: 'admin', isAdmin: true }, response: null });
    canAccessCertificate.mockResolvedValueOnce(true);
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
    requireSession.mockResolvedValueOnce({ session: { uid: 20, role: 'instructor' }, response: null });
    canAccessCertificate.mockResolvedValueOnce(true);
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('certificate PDF is available to the holder', async () => {
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('another learner cannot download the certificate PDF', async () => {
    requireSession.mockResolvedValue({ session: { uid: 99, role: 'learner' }, response: null });
    canAccessCertificate.mockResolvedValue(false);
    expect((await getPdf(request, params('CERT-123'))).status).toBe(403);
});

test('an administrator can download the certificate PDF', async () => {
    requireSession.mockResolvedValue({ session: { uid: 2, role: 'admin', isAdmin: true }, response: null });
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('the course owner instructor can download the certificate PDF', async () => {
    requireSession.mockResolvedValue({ session: { uid: 20, role: 'instructor' }, response: null });
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('another instructor is denied the certificate PDF', async () => {
    requireSession.mockResolvedValue({ session: { uid: 40, role: 'instructor' }, response: null });
    canAccessCertificate.mockResolvedValue(false);
    expect((await getPdf(request, params('CERT-123'))).status).toBe(403);
});

test('revoked certificates and unavailable Chromium do not return a PDF', async () => {
    prisma.certificate.findUnique.mockResolvedValueOnce({ ...cert, status: 'revoked' });
    expect((await getPdf(request, params('CERT-123'))).status).toBe(409);
    prisma.certificate.findUnique.mockResolvedValueOnce(cert);
    renderCertificatePdf.mockRejectedValueOnce(new Error('PDF_UNAVAILABLE'));
    expect((await getPdf(request, params('CERT-123'))).status).toBe(503);
});

test('questionnaire-gated certificates do not return a PDF before completion', async () => {
    prisma.certificate.findUnique.mockResolvedValue({
        ...cert,
        enrollment: {
            ...cert.enrollment,
            questionnaireResponses: [],
            courses: { ...cert.enrollment.courses, questionnaire: { id: 9, enabled: true, requiredForCertificate: true, deletedAt: null } },
        },
    });
    const response = await getPdf(request, params('CERT-123'));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('QUESTIONNAIRE_REQUIRED');
    expect(renderCertificatePdf).not.toHaveBeenCalled();
});

test('PDF access returns 404 for another learner when the certificate is unknown to the route', async () => {
    prisma.certificate.findUnique.mockResolvedValue(null);
    expect((await getPdf(request, params('CERT-123'))).status).toBe(404);
});

test('render-data is escaped and exposes the QR payload and hours', async () => {
    const body = await (await getRenderData(request, params('CERT-123'))).json();
    expect(body).toEqual(expect.objectContaining({
        recipient: '&lt;Ada&gt;',
        course: 'Course &lt;X&gt;',
        hours: 2,
        verifyUrl: 'https://app.example.test/verify/CERT-123',
    }));
});

test('render-data QR payload equals the application verify URL', async () => {
    const body = await (await getRenderData(request, params('CERT-123'))).json();
    expect(body.verifyUrl).toBe('https://app.example.test/verify/CERT-123');
});

test('render-data reports certificate hours from the renderer data', async () => {
    const body = await (await getRenderData(request, params('CERT-123'))).json();
    expect(body.hours).toBe(2);
});

test('Chromium failure returns 503 PDF_UNAVAILABLE', async () => {
    renderCertificatePdf.mockRejectedValue(new Error('Chromium missing'));
    const response = await getPdf(request, params('CERT-123'));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe('PDF_UNAVAILABLE');
    expect(body.error.message).toMatch(/[฀-๿]/);
});

test('repeated PDF requests preserve the response contract', async () => {
    await getPdf(request, params('CERT-123'));
    await getPdf(request, params('CERT-123'));
    expect(renderCertificatePdf).toHaveBeenCalledWith(4);
    expect(renderCertificatePdf).toHaveBeenCalledTimes(2);
});

// Regression (smoke 2026-11-14): the seeded holder of an issued certificate
// had answered nothing, so a valid download answered 409. The gate is right;
// once the holder has answered, the same certificate must download.
test('a questionnaire-course certificate downloads once its holder has answered', async () => {
    prisma.certificate.findUnique.mockResolvedValue({
        ...cert,
        enrollment: {
            ...cert.enrollment,
            questionnaireResponses: [{ questionnaireId: 9n }],
            courses: { ...cert.enrollment.courses, questionnaire: { id: 9n, enabled: true, requiredForCertificate: true, deletedAt: null } },
        },
    });
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('a path certificate is never held by its anchor course questionnaire', async () => {
    prisma.certificate.findUnique.mockResolvedValue({
        ...cert,
        learningPathId: 3,
        enrollment: {
            ...cert.enrollment,
            questionnaireResponses: [],
            courses: { ...cert.enrollment.courses, questionnaire: { id: 9, enabled: true, requiredForCertificate: true, deletedAt: null } },
        },
    });
    expect((await getPdf(request, params('CERT-123'))).status).toBe(200);
});

test('every PDF error carries a Thai message', async () => {
    const thai = /[฀-๿]/;
    prisma.certificate.findUnique.mockResolvedValueOnce(null);
    const missing = await (await getPdf(request, params('CERT-123'))).json();
    canAccessCertificate.mockResolvedValueOnce(false);
    const forbidden = await (await getPdf(request, params('CERT-123'))).json();
    prisma.certificate.findUnique.mockResolvedValueOnce({ ...cert, status: 'revoked' });
    const revoked = await (await getPdf(request, params('CERT-123'))).json();
    for (const body of [missing, forbidden, revoked]) expect(body.error.message).toMatch(thai);
});

test('an over-long code is refused before any database read', async () => {
    const response = await getPdf(request, params('x'.repeat(200)));
    expect(response.status).toBe(404);
    expect(prisma.certificate.findUnique).not.toHaveBeenCalled();
});

test('render-data applies the same questionnaire hold as the PDF', async () => {
    prisma.certificate.findUnique.mockResolvedValue({
        ...cert,
        enrollment: {
            ...cert.enrollment,
            questionnaireResponses: [],
            courses: { ...cert.enrollment.courses, questionnaire: { id: 9, enabled: true, requiredForCertificate: true, deletedAt: null } },
        },
    });
    const response = await getRenderData(request, params('CERT-123'));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('QUESTIONNAIRE_REQUIRED');
});

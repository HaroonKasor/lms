import { decideCertificateRequest, issueCertificate, requestCourseCertificate } from './certificates';
import { approveRoundEnrollment } from './service';

const baseEnrollment = {
    id: 7,
    userId: 5,
    cohorts: { authoringCertificate: 'issue', autoApproveCertificate: true },
    courses: { authoringType: 'CLASSROOM', authoringCertificate: 'none' },
    organization_users: { users: { username: 'learner', profile: {} } },
};

describe('course authoring certificates and approval', () => {
    test('an automatic round certificate is issued on completion', async () => {
        const certificate = { findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 11, status: 'issued' }), create: jest.fn().mockResolvedValue({ id: 11 }) };
        const tx = { certificate, certificateRequest: { findUnique: jest.fn() } };

        await expect(requestCourseCertificate(tx, baseEnrollment)).resolves.toMatchObject({ issued: true });
        expect(certificate.create).toHaveBeenCalledTimes(1);
    });

    test('N2: a concurrent certificate insert uses the existing enrollment certificate', async () => {
        const existing = { id: 11, status: 'issued' };
        const certificate = {
            findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(existing),
            create: jest.fn().mockRejectedValueOnce(Object.assign(new Error('unique enrollment constraint'), { code: 'P2002' })),
        };
        await expect(issueCertificate({ certificate }, baseEnrollment)).resolves.toEqual({ certificate: existing, issued: false });
        expect(certificate.create).toHaveBeenCalledTimes(1);
        expect(certificate.findUnique).toHaveBeenCalledTimes(2);
    });

    test('a required questionnaire holds completion certificate issuance', async () => {
        const certificate = { findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 11, status: 'issued' }), create: jest.fn().mockResolvedValue({ id: 11 }) };
        const questionnaireResponse = { findUnique: jest.fn().mockResolvedValue(null) };
        const tx = { certificate, certificateRequest: { findUnique: jest.fn() }, questionnaireResponse };
        const enrollment = {
            ...baseEnrollment,
            courseId: 8,
            courses: {
                ...baseEnrollment.courses,
                questionnaireId: 20n,
                questionnaire: { enabled: true, requiredForCertificate: true },
            },
        };
        await expect(requestCourseCertificate(tx, enrollment)).resolves.toEqual({
            pending: true,
            reasonCode: 'QUESTIONNAIRE_REQUIRED',
        });
        expect(certificate.create).not.toHaveBeenCalled();

        questionnaireResponse.findUnique.mockResolvedValue({ id: 55n });
        await expect(requestCourseCertificate(tx, enrollment)).resolves.toMatchObject({ issued: true });
        await requestCourseCertificate(tx, enrollment);
        expect(certificate.create).toHaveBeenCalledTimes(1);
    });

    test('a manual round certificate enters the approval queue', async () => {
        const certificateRequest = { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 12, status: 'pending' }) };
        const tx = { certificate: { findUnique: jest.fn() }, certificateRequest };

        await expect(requestCourseCertificate(tx, {
            ...baseEnrollment,
            cohorts: { authoringCertificate: 'issue', autoApproveCertificate: false },
        })).resolves.toMatchObject({ issued: false });
        expect(certificateRequest.create).toHaveBeenCalledTimes(1);
    });

    test('EXAM course completion never creates a certificate request', async () => {
        const tx = { certificate: { findUnique: jest.fn() }, certificateRequest: { findUnique: jest.fn() } };

        await expect(requestCourseCertificate(tx, {
            ...baseEnrollment,
            courses: { authoringType: 'EXAM' },
        })).resolves.toEqual({ skipped: true });
        expect(tx.certificateRequest.findUnique).not.toHaveBeenCalled();
    });

    test('approving an enrolment copies the round learning dates', async () => {
        const update = jest.fn().mockResolvedValue({ id: 7 });
        const tx = { enrollment: { update } };

        await approveRoundEnrollment(tx, {
            id: 7,
            status: 'pending',
            cohorts: { start_at: new Date('2026-01-01'), end_at: new Date('2026-02-01') },
        });

        expect(update).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                learningStartAt: new Date('2026-01-01'),
                learningEndAt: new Date('2026-02-01'),
            }),
        }));
    });

    test('certificate rejection accepts no reason argument', async () => {
        const updateMany = jest.fn().mockResolvedValue({ count: 1 });
        const findUniqueOrThrow = jest.fn().mockResolvedValue({ id: 3, status: 'rejected' });
        const tx = { certificateRequest: { updateMany, findUniqueOrThrow }, certificate: { findUnique: jest.fn() } };

        await decideCertificateRequest(tx, { id: 3, status: 'pending' }, 'rejected', 10);

        expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 3, status: 'pending' },
            data: expect.not.objectContaining({ reason: expect.anything() }),
        }));
    });

    test('a revoked or issued certificate is immutable when questionnaire release retries', async () => {
        const revoked = { id: 88, status: 'revoked', issuedAt: new Date('2026-01-02') };
        const tx = { certificate: { findUnique: jest.fn().mockResolvedValue(revoked), create: jest.fn() } };
        await expect(issueCertificate(tx, baseEnrollment)).resolves.toEqual({ certificate: revoked, issued: false });
        expect(tx.certificate.create).not.toHaveBeenCalled();
    });

    test('a decided manual request remains decided on a retry', async () => {
        const decided = { id: 12, status: 'rejected', decidedAt: new Date() };
        const tx = { certificateRequest: { findUnique: jest.fn().mockResolvedValue(decided), create: jest.fn() } };
        await expect(requestCourseCertificate(tx, { ...baseEnrollment, cohorts: { authoringCertificate: 'issue', autoApproveCertificate: false } })).resolves.toMatchObject({ request: decided });
        expect(tx.certificateRequest.create).not.toHaveBeenCalled();
    });
});

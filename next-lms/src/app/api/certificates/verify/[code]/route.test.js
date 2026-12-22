/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { certificate: { findUnique: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '198.51.100.8') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));

import prisma from '@/lib/prisma';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { GET } from './route';

const params = (code) => ({ params: Promise.resolve({ code }) });

beforeEach(() => {
  jest.clearAllMocks();
  takeRateLimitToken.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
});

test('returns only the public verification fields', async () => {
  prisma.certificate.findUnique.mockResolvedValue({
    recipientName: 'Ada Learner',
    issuedAt: new Date('2026-01-02T03:04:05.000Z'),
    status: 'issued',
    learningPathId: null,
    learningPath: null,
    enrollment: {
      userId: 999,
      courses: { title: 'Secure APIs', estimatedMinutes: 90, secret: 'never expose' },
    },
  });

  const response = await GET(
    new Request('http://localhost/api/certificates/verify/cert_x'),
    params('cert_1234567890123456789012345678901234567890123'),
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toEqual({
    holderName: 'Ada Learner', title: 'Secure APIs', issuedAt: '2026-01-02T03:04:05.000Z',
    hours: 1.5, status: 'valid', type: 'course',
  });
  expect(JSON.stringify(body)).not.toContain('999');
  expect(JSON.stringify(body)).not.toContain('secret');
});

test('returns the same not-found response for malformed and unknown codes', async () => {
  const malformed = await GET(new Request('http://localhost'), params('../bad'));
  expect(malformed.status).toBe(404);
  await expect(malformed.json()).resolves.toEqual({ error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
  expect(prisma.certificate.findUnique).not.toHaveBeenCalled();

  prisma.certificate.findUnique.mockResolvedValue(null);
  const unknown = await GET(new Request('http://localhost'), params('CERT-UNKNOWN'));
  expect(unknown.status).toBe(404);
  await expect(unknown.json()).resolves.toEqual({ error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
});

test('hides the holder name for a purged revoked certificate', async () => {
  prisma.certificate.findUnique.mockResolvedValue({
    recipientName: 'Former Learner',
    revokedReason: 'HOLDER_PURGED',
    issuedAt: new Date('2026-01-02T03:04:05.000Z'),
    status: 'revoked',
    learningPathId: null,
    learningPath: null,
    enrollment: { courses: { title: 'Secure APIs', estimatedMinutes: 90 } },
  });

  const response = await GET(
    new Request('http://localhost/api/certificates/verify/cert_x'),
    params('cert_1234567890123456789012345678901234567890123'),
  );

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({
    holderName: null,
    title: 'Secure APIs',
    issuedAt: '2026-01-02T03:04:05.000Z',
    hours: 1.5,
    status: 'revoked',
    type: 'course',
  });
});

test.each(['ADMIN_REVOKED', null, 'FRAUD'])('QA round 2 F14: any revoked certificate (reason %s) shows no holder name', async (revokedReason) => {
  prisma.certificate.findUnique.mockResolvedValue({
    recipientName: 'Still Named',
    revokedReason,
    issuedAt: new Date('2026-01-02T03:04:05.000Z'),
    status: 'revoked',
    learningPathId: null,
    learningPath: null,
    enrollment: { courses: { title: 'Secure APIs', estimatedMinutes: 90 } },
  });
  const response = await GET(new Request('http://localhost/api/certificates/verify/cert_x'), params('cert_1234567890123456789012345678901234567890123'));
  const body = await response.json();
  expect(body.status).toBe('revoked');
  expect(body.holderName).toBeNull();
  expect(JSON.stringify(body)).not.toContain('Still Named');
});

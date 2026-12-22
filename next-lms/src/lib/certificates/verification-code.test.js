/** @jest-environment node */

import { generateCertificateVerifyCode, isValidCertificateVerifyCode } from './verification-code';

test('certificate verification codes are URL-safe and contain 256 random bits', () => {
  const first = generateCertificateVerifyCode();
  const second = generateCertificateVerifyCode();
  expect(first).toMatch(/^cert_[A-Za-z0-9_-]{43}$/);
  expect(second).toMatch(/^cert_[A-Za-z0-9_-]{43}$/);
  expect(first).not.toBe(second);
  expect(isValidCertificateVerifyCode(first)).toBe(true);
  expect(isValidCertificateVerifyCode('CERT-LEGACY-ABC')).toBe(true);
  expect(isValidCertificateVerifyCode('../not-a-code')).toBe(false);
});

import { randomBytes } from 'crypto';

const NEW_CODE_PATTERN = /^cert_[A-Za-z0-9_-]{43}$/;
const LEGACY_CODE_PATTERN = /^(?:CERT|PATH)-[A-Z0-9-]{1,59}$/;

/** Generates a 256-bit, URL-safe code suitable for a public certificate URL. */
export function generateCertificateVerifyCode() {
    return `cert_${randomBytes(32).toString('base64url')}`;
}

/** Accepts newly issued codes and the legacy codes that must remain verifiable. */
export function isValidCertificateVerifyCode(value) {
    const code = String(value || '').trim();
    return NEW_CODE_PATTERN.test(code) || LEGACY_CODE_PATTERN.test(code);
}

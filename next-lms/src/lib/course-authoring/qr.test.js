/** @jest-environment node */

import { createRoundQrToken, verifyRoundQrToken } from './qr';

describe('round QR tokens', () => {
    const secret = 'test-secret-with-at-least-thirty-two-characters';

    beforeEach(() => {
        process.env.ROUND_QR_SIGNING_SECRET = secret;
    });

    afterEach(() => {
        delete process.env.ROUND_QR_SIGNING_SECRET;
    });

    test('an expired round QR token cannot be verified', async () => {
        jest.useFakeTimers({ now: new Date('2026-11-03T00:00:00Z').getTime() });
        process.env.ROUND_QR_TTL_HOURS = '1';
        const token = await createRoundQrToken({ kind: 'round-qr-enroll' });
        jest.setSystemTime(new Date('2026-11-03T02:00:00Z').getTime());

        await expect(verifyRoundQrToken(token)).resolves.toBeNull();
        jest.useRealTimers();
    });

    test('regenerating a round QR produces a distinct signed token', async () => {
        const first = await createRoundQrToken({ kind: 'round-qr-enroll', nonce: crypto.randomUUID() });
        const second = await createRoundQrToken({ kind: 'round-qr-enroll', nonce: crypto.randomUUID() });

        expect(second).not.toBe(first);
    });
});

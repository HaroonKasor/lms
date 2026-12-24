/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $executeRaw: jest.fn() } }));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: {} }));

import prisma from '@/lib/prisma';
import { logCookieConsent, normalizeConsentPayload } from './cookie-consent';

test.each([
    { choice: 'essential', categories: { analytics: true } },
    { choice: 'essential', categories: { marketing: true } },
    { choice: 'all', categories: { analytics: true, marketing: false } },
    { choice: 'custom', categories: { necessary: false } },
])('refuses to audit inconsistent consent %j', async (consent) => {
    await expect(logCookieConsent({ consent })).rejects.toMatchObject({ code: 'CONSENT_PAYLOAD_INVALID' });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test.each([
    ['essential', false, false], ['all', true, true], ['custom', true, false],
])('accepts consistent %s consent', (choice, analytics, marketing) => {
    expect(normalizeConsentPayload({ choice, categories: { analytics, marketing } })).toMatchObject({
        choice, categories: { necessary: true, analytics, marketing },
    });
});

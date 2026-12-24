/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/cookie-consent', () => ({ listCookieConsentLogs: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { listCookieConsentLogs } from '@/lib/server/cookie-consent';
import { GET } from './route';

const findIdentity = (value) => {
    if (Array.isArray(value)) return value.flatMap(findIdentity);
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, item]) => (/ip|user.?agent|username|email/i.test(key) ? [key] : findIdentity(item)));
};

describe('cookie-consent log read', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true }, response: null });
        listCookieConsentLogs.mockResolvedValue({
            items: [{ id: 1, consentId: 'c1', userId: 9, choice: 'essential', categories: { analytics: false }, policyVersion: 'v1', source: 'banner', requestedIp: '203.0.113.3', userAgent: 'private-agent', username: 'private-user', email: 'private@example.test' }],
            totalCount: 1, page: 1, limit: 20, filters: {},
        });
    });

    test('escapes formulas in every column, including historical untrusted source and policy version', async () => {
        listCookieConsentLogs.mockResolvedValueOnce({ items: [{
            createdAt: ' =1+1', consentId: ' +1', userId: '-1', choice: '@SUM(1)',
            categories: { analytics: true, marketing: false },
            policyVersion: '\t=2+2', source: '\r\n=HYPERLINK("https://example.test")',
        }] });
        const response = await GET(new Request('http://localhost/api/admin/cookie-consent-logs?format=csv'));
        expect(response.status).toBe(200);
        expect(await response.text()).toContain(`"'=1+1","'+1","'-1","'@SUM(1)","yes","no","'=2+2","'=HYPERLINK(""https://example.test"")"`);
    });

    test('is admin-only and removes IP, user agent, username, and email from JSON and CSV reads', async () => {
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 401 }) });
        expect((await GET(new Request('http://localhost/api/admin/cookie-consent-logs'))).status).toBe(401);
        const json = await (await GET(new Request('http://localhost/api/admin/cookie-consent-logs'))).json();
        expect(findIdentity(json)).toEqual([]);
        const csv = await (await GET(new Request('http://localhost/api/admin/cookie-consent-logs?format=csv'))).text();
        expect(csv).not.toMatch(/203\.0\.113\.3|private-agent|private-user|private@example/i);
    });
});

/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '198.51.100.1') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn(async (request) => ({ data: await request.json() })) }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => false), sendNewsletterSubscriptionNotification: jest.fn() }));
jest.mock('@/lib/server/newsletter', () => ({ subscribeNewsletter: jest.fn() }));

import { subscribeNewsletter } from '@/lib/server/newsletter';
import { POST } from './route';

const request = () => new Request('http://localhost/api/newsletter/subscribe', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.test' }),
});

test('already subscribed and new subscriptions have identical public responses', async () => {
    subscribeNewsletter.mockResolvedValueOnce({ state: 'subscribed' });
    const first = await POST(request());
    subscribeNewsletter.mockResolvedValueOnce({ state: 'already_subscribed' });
    const second = await POST(request());
    expect(first.status).toBe(second.status);
    await expect(first.json()).resolves.toEqual(await second.json());
});

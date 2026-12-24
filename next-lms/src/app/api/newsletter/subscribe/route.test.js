/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { newsletterSubscriber: { create: jest.fn(), updateMany: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '198.51.100.1') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(), sendNewsletterSubscriptionNotification: jest.fn() }));
jest.mock('@/lib/server/newsletter', () => ({ subscribeNewsletter: jest.fn() }));

import prisma from '@/lib/prisma';
import { hasMailConfig, sendNewsletterSubscriptionNotification } from '@/lib/server/mailer';
import { subscribeNewsletter } from '@/lib/server/newsletter';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { POST } from './route';

const email = 'person@example.test';
const request = (body = { email }, type = 'application/json') => new Request('http://localhost/api/newsletter/subscribe', {
    method: 'POST', headers: { 'content-type': type },
    body: typeof body === 'string' ? body : JSON.stringify(body),
});

beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(process, 'env', { ...process.env, CONTACT_FORM_TO: 'contact@example.test' });
    delete process.env.NEWSLETTER_NOTIFY_TO;
    hasMailConfig.mockReturnValue(true);
    subscribeNewsletter.mockResolvedValue({ state: 'subscribed' });
    sendNewsletterSubscriptionNotification.mockResolvedValue(undefined);
    takeRateLimitToken.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
});

afterEach(() => jest.restoreAllMocks());

test('SMTP without a newsletter recipient skips mail and logs a PII-free warning', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await POST(request());
    expect(result.status).toBe(200);
    expect(subscribeNewsletter).toHaveBeenCalledTimes(1);
    expect(sendNewsletterSubscriptionNotification).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('[newsletter/subscribe] NEWSLETTER_NOTIFY_TO is not configured');
});

test('only new and reactivated subscriptions notify, with identical public responses on repeat', async () => {
    process.env.NEWSLETTER_NOTIFY_TO = ' notify@example.test ';
    subscribeNewsletter.mockResolvedValueOnce({ state: 'subscribed' })
        .mockResolvedValueOnce({ state: 'already_subscribed' })
        .mockResolvedValueOnce({ state: 'reactivated' });
    const first = await POST(request({ email, source: 'footer-signup' }));
    const repeat = await POST(request());
    const reactivated = await POST(request());
    expect([first.status, repeat.status, reactivated.status]).toEqual([200, 200, 200]);
    const responseBody = { success: true, state: 'subscribed', message: 'Subscription successful.' };
    for (const response of [first, repeat, reactivated]) {
        await expect(response.json()).resolves.toEqual(responseBody);
    }
    expect(sendNewsletterSubscriptionNotification.mock.calls).toEqual([
        [{ notifyTo: 'notify@example.test', subscriberEmail: email, source: 'footer-signup' }],
        [{ notifyTo: 'notify@example.test', subscriberEmail: email, source: 'footer' }],
    ]);
});

test('a configured recipient still needs a mail provider', async () => {
    process.env.NEWSLETTER_NOTIFY_TO = 'notify@example.test';
    hasMailConfig.mockReturnValue(false);
    expect((await POST(request())).status).toBe(200);
    expect(sendNewsletterSubscriptionNotification).not.toHaveBeenCalled();
});

test.each([
    [400, 'INVALID_EMAIL', 'email', { email: '' }],
    [400, 'INVALID_EMAIL', 'email', { email: ['person@example.test'] }],
    [400, 'INVALID_EMAIL', 'email', { email: 'a'.repeat(321) + '@example.test' }],
    [400, 'INVALID_SOURCE', 'source', { email, source: '<b>site</b>' }],
    [400, 'INVALID_SOURCE', 'source', { email, source: 'x'.repeat(65) }],
    [400, 'INVALID_SOURCE', 'source', { email, source: true }],
    [400, 'INVALID_JSON', undefined, '{invalid'],
    [413, 'PAYLOAD_TOO_LARGE', undefined, ' '.repeat(65_537)],
    [415, 'INVALID_JSON', undefined, { email }, 'text/plain'],
])('HTTP %i %s returns Thai text in the footer-compatible shape', async (status, code, field, body, type = 'application/json') => {
    const response = await POST(request(body, type));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
        error: expect.stringMatching(/[\u0E00-\u0E7F]/),
        code,
        ...(field ? { field } : {}),
    });
    expect(subscribeNewsletter).not.toHaveBeenCalled();
});

test('newsletter rate limiting keeps Retry-After and coded Thai display text', async () => {
    takeRateLimitToken.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 60 });
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(await response.json()).toEqual({ error: expect.stringMatching(/[\u0E00-\u0E7F]/), code: 'RATE_LIMITED' });
    expect(subscribeNewsletter).not.toHaveBeenCalled();
});

test('a subscription failure hides internal error details', async () => {
    const logging = jest.spyOn(console, 'error').mockImplementation(() => {});
    subscribeNewsletter.mockRejectedValueOnce(new Error('database detail'));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/[\u0E00-\u0E7F]/), code: 'INTERNAL_ERROR' });
    expect(logging).toHaveBeenCalledWith('[newsletter/subscribe] failed');
});

test.each(['missing', 'unsubscribed', 'active'])('simultaneous requests for a %s subscription are idempotent', async (initialState) => {
    process.env.NEWSLETTER_NOTIFY_TO = 'notify@example.test';
    const { create, updateMany } = prisma.newsletterSubscriber;
    let row = initialState === 'missing' ? null : { email, status: initialState };
    create.mockImplementation(async ({ data }) => {
        await Promise.resolve();
        // Model the database's unique index at the point both writes compete.
        if (row) throw Object.assign(new Error('unique constraint'), { code: 'P2002' });
        row = data;
        return { id: 1n };
    });
    updateMany.mockImplementation(async ({ where, data }) => {
        await Promise.resolve();
        if (row?.email !== where.email || row.status === where.status.not) return { count: 0 };
        row = { ...row, ...data };
        return { count: 1 };
    });
    subscribeNewsletter.mockImplementation(jest.requireActual('@/lib/server/newsletter').subscribeNewsletter);

    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await Promise.all(responses.map((response) => response.json()))).toEqual(
        Array(2).fill({ success: true, state: 'subscribed', message: 'Subscription successful.' }),
    );
    expect(row.status).toBe('active');
    expect(sendNewsletterSubscriptionNotification).toHaveBeenCalledTimes(initialState === 'active' ? 0 : 1);
    if (initialState === 'unsubscribed') {
        expect(row).toMatchObject({ subscribedAt: expect.any(Date), unsubscribedAt: null });
    }
});

/** @jest-environment node */
import { createSessionToken, getSessionSecret, verifySessionToken } from './session';

const original = { SESSION_SECRET: process.env.SESSION_SECRET, NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET };
beforeEach(() => {
    delete process.env.SESSION_SECRET;
    delete process.env.NEXTAUTH_SECRET;
});
afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
});

test('session signing fails closed without configured credentials', async () => {
    expect(() => getSessionSecret()).toThrow('SESSION_SECRET');
    await expect(createSessionToken({ uid: 1 })).rejects.toThrow('SESSION_SECRET');
    await expect(verifySessionToken('fixture.signature')).resolves.toBeNull();
});

test('configured signing secret is used and verification fails when it is removed', async () => {
    process.env.SESSION_SECRET = 'mock-session-fixture'.repeat(2);
    const signed = await createSessionToken({ uid: 1 });
    await expect(verifySessionToken(signed)).resolves.toMatchObject({ uid: 1 });
    delete process.env.SESSION_SECRET;
    await expect(verifySessionToken(signed)).resolves.toBeNull();
});

test('production excludes surrounding whitespace when checking the minimum signing secret length', () => {
    jest.replaceProperty(process, 'env', { ...process.env, NODE_ENV: 'production' });
    try {
        process.env.SESSION_SECRET = ' ' + 'x'.repeat(30) + ' ';
        expect(() => getSessionSecret()).toThrow(/at least 32 characters/);
        process.env.SESSION_SECRET = 'x'.repeat(32);
        expect(() => getSessionSecret()).toThrow(/repeated character/);
        process.env.SESSION_SECRET = 'replace-with-a-strong-session-secret';
        expect(() => getSessionSecret()).toThrow(/placeholder/);
        process.env.SESSION_SECRET = 'qa-session-test-fixture-value-above-minimum';
        expect(typeof getSessionSecret()).toBe('string');
    } finally {
        jest.restoreAllMocks();
    }
});

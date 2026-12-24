/** @jest-environment node */
import { hashPiiValue } from './pii';

const keys = ['PII_HASH_SALT', 'SESSION_SECRET', 'NEXTAUTH_SECRET'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
beforeEach(() => {
    keys.forEach((key) => { delete process.env[key]; });
});
afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
});

test('non-empty PII cannot be hashed using a default salt', () => {
    expect(() => hashPiiValue('fixture')).toThrow('PII_HASH_SALT');
    expect(hashPiiValue('')).toBe('');
});

test('configured salt takes precedence and rotation changes the reference', () => {
    process.env.SESSION_SECRET = 'mock-session-salt';
    const withSession = hashPiiValue('fixture');
    process.env.PII_HASH_SALT = 'mock-pii-salt';
    expect(hashPiiValue('fixture')).not.toBe(withSession);
    expect(hashPiiValue('fixture')).toBe(hashPiiValue('fixture'));
});

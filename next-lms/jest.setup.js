require('@testing-library/jest-dom');

// Unit tests use deterministic, test-only credentials.
process.env.SESSION_SECRET = 'test-only-session-signing-fixture-value';
process.env.PII_HASH_SALT = 'test-only-pii-hashing-fixture-value';

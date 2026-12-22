/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $transaction: jest.fn() } }));

import prisma from '@/lib/prisma';
import { verifyEmailToken, consumeVerificationToken } from './email-verification';
import { generateUniqueUsername, usernameCandidate } from './username';

describe('verifyEmailToken', () => {
    const run = (record, count = 1) => {
        const tx = {
            emailVerificationToken: { findUnique: jest.fn(async () => record), updateMany: jest.fn(async () => ({ count })) },
            user: { update: jest.fn(async () => ({})) },
        };
        prisma.$transaction.mockImplementation(async (work) => work(tx));
        return tx;
    };
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);

    test('unknown token is invalid', async () => {
        run(null);
        await expect(verifyEmailToken('x')).resolves.toBe('invalid');
    });

    test('an unused token past its lifetime is expired and verifies nothing', async () => {
        const tx = run({ id: 1, userId: 2, expiresAt: past, usedAt: null, user: { emailVerified: false } });
        await expect(verifyEmailToken('x')).resolves.toBe('expired');
        expect(tx.user.update).not.toHaveBeenCalled();
    });

    test('a valid token verifies the account once', async () => {
        const tx = run({ id: 1, userId: 2, expiresAt: future, usedAt: null, user: { emailVerified: false } });
        await expect(verifyEmailToken('x')).resolves.toBe('ok');
        expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 2 }, data: { emailVerified: true } });
    });

    test('a second click on an already verified account is ok, on an unverified one invalid', async () => {
        run({ id: 1, userId: 2, expiresAt: future, usedAt: past, user: { emailVerified: true } });
        await expect(verifyEmailToken('x')).resolves.toBe('ok');
        run({ id: 1, userId: 2, expiresAt: future, usedAt: past, user: { emailVerified: false } });
        await expect(verifyEmailToken('x')).resolves.toBe('invalid');
    });

    test('losing the consume race is invalid; the boolean wrapper agrees', async () => {
        run({ id: 1, userId: 2, expiresAt: future, usedAt: null, user: { emailVerified: false } }, 0);
        await expect(consumeVerificationToken('x')).resolves.toBe(false);
    });
});

describe('generated usernames', () => {
    test('always satisfy the register username rule', () => {
        for (const email of ['napatsorn.m@gmail.com', 'ก@x.co', 'a@b.co', `${'x'.repeat(80)}@y.co`, 'A.B_C-D+tag@x.co', '@x.co', '']) {
            expect(usernameCandidate(email)).toMatch(/^[A-Za-z0-9._-]{3,30}$/);
        }
    });

    test('skip taken candidates and give up after the attempt limit', async () => {
        let n = 0;
        const bytes = () => Buffer.from([n, n, n, n, n, n++]);
        const db = { user: { findUnique: jest.fn(async ({ where }) => (where.username.endsWith('aaaaaa') ? { id: 1 } : null)) } };
        // first candidate userme-aaaaaa is taken, the second is free
        await expect(generateUniqueUsername('me@x.co', db, { randomBytes: bytes })).resolves.toBe('userme-bbbbbb');
        const full = { user: { findUnique: jest.fn(async () => ({ id: 1 })) } };
        await expect(generateUniqueUsername('me@x.co', full, { attempts: 3 })).resolves.toBeNull();
        expect(full.user.findUnique).toHaveBeenCalledTimes(3);
    });
});

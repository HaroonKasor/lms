/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { $queryRaw: jest.fn(), $executeRaw: jest.fn() },
}));

import prisma from '@/lib/prisma';
import { consumePasswordResetToken } from './password-reset';

beforeEach(() => jest.resetAllMocks());

test('two consumers reading the same reset token can claim it only once', async () => {
    prisma.$queryRaw.mockResolvedValue([{ id: 1n, userId: 7n }]);
    let used = false;
    prisma.$executeRaw.mockImplementation(async ([before, after]) => {
        // Both consumers see the unused row. Only a conditional update can
        // distinguish the winner from the loser at write time.
        expect(before).toMatch(/UPDATE password_reset_tokens/);
        expect(before).toMatch(/WHERE token_hash =\s*$/);
        expect(after).toMatch(/AND used_at IS NULL AND expires_at > NOW\(\)/);
        if (used) return 0;
        used = true;
        return 1;
    });
    const results = await Promise.all([
        consumePasswordResetToken('test-link'),
        consumePasswordResetToken('test-link'),
    ]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(results).toEqual([{ id: 1, userId: 7 }, null]);
});

test('a token that expires between the read and the update is invalid', async () => {
    prisma.$queryRaw.mockResolvedValue([{ id: 1n, userId: 7n }]);
    prisma.$executeRaw.mockResolvedValue(0);
    expect(await consumePasswordResetToken('test-link')).toBeNull();
});

test('a missing or unusable token never issues an update', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    expect(await consumePasswordResetToken('test-link')).toBeNull();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

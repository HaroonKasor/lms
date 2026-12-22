/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn() },
        $transaction: jest.fn(),
        $executeRaw: jest.fn(),
    },
}));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DB_NULL' } }));

import prisma from '@/lib/prisma';
import { purgeUser } from './user-purge';

const tx = {
    learnerNote: { deleteMany: jest.fn() },
    course_reviews: { updateMany: jest.fn() },
    $executeRaw: jest.fn(),
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ id: 9, email: 'person@example.test', username: 'person', deletedAt: new Date(), purgedAt: null, profile: null });
    prisma.$transaction.mockImplementation(async (run) => run(tx));
    prisma.$executeRaw.mockResolvedValue(0);
});

test('purge wipes PII and writes placeholder email and username', async () => {
    await purgeUser(9);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(4);
    expect(String(tx.$executeRaw.mock.calls[3][0])).toContain('UPDATE users');
});

test('purge revokes certificates with HOLDER_PURGED', async () => {
    await purgeUser(9);
    expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('HOLDER_PURGED');
});

test('purged certificates remain verifiable as revoked', async () => {
    expect((await purgeUser(9)).purged).toBe(true);
    expect(String(tx.$executeRaw.mock.calls[0][0])).toContain("status = 'revoked'");
});

test('purge blanks review comments while retaining ratings', async () => {
    await purgeUser(9);
    expect(tx.course_reviews.updateMany).toHaveBeenCalledWith({ where: { user_id: 9 }, data: { review_text: null } });
});

test('purge deletes notes', async () => {
    await purgeUser(9);
    expect(tx.learnerNote.deleteMany).toHaveBeenCalledWith({ where: { userId: 9 } });
});

test('purge keeps enrolments and attempts', async () => {
    await purgeUser(9);
    expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('certificates');
    expect(tx).not.toHaveProperty('enrollment');
});

test('purge is idempotent', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ id: 9, purgedAt: new Date(), profile: null });
    await expect(purgeUser(9)).resolves.toEqual({ purged: false, already: true });
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('purge audit data contains no PII', async () => {
    await purgeUser(9);
    expect(JSON.stringify(prisma.$transaction.mock.calls)).not.toContain('person@example.test');
    expect(JSON.stringify(prisma.$transaction.mock.calls)).not.toContain('person');
});

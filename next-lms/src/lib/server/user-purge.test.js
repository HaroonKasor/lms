/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(), $executeRaw: jest.fn(),
} }));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DB_NULL' } }));
import prisma from '@/lib/prisma';
import { purgeUser } from './user-purge';

test('purge revokes certificates, removes notes and anonymizes the holder without deleting learning rows', async () => {
    const tx = { learnerNote: { deleteMany: jest.fn() }, course_reviews: { updateMany: jest.fn() }, $executeRaw: jest.fn() };
    prisma.user.findUnique.mockResolvedValue({ id: 9, deletedAt: new Date(), profile: null });
    prisma.$transaction.mockImplementation(async (run) => run(tx));
    prisma.$executeRaw.mockResolvedValue(0);
    await expect(purgeUser(9)).resolves.toEqual({ purged: true, already: false });
    expect(tx.learnerNote.deleteMany).toHaveBeenCalledWith({ where: { userId: 9 } });
    expect(tx.course_reviews.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { review_text: null } }));
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(4);
    // Path certificates (no enrolment) are revoked through their holder column.
    expect(tx.$executeRaw.mock.calls.some((call) => String(call[0]).includes('WHERE user_id = '))).toBe(true);
});

test('QA round 2 F5: both certificate revokes also wipe recipient_name', async () => {
    const tx = { learnerNote: { deleteMany: jest.fn() }, course_reviews: { updateMany: jest.fn() }, $executeRaw: jest.fn() };
    prisma.user.findUnique.mockResolvedValue({ id: 9, deletedAt: new Date(), profile: null });
    prisma.$transaction.mockImplementation(async (run) => run(tx));
    await purgeUser(9);
    const revokes = tx.$executeRaw.mock.calls.map((call) => call[0].join('?')).filter((sql) => sql.includes('HOLDER_PURGED'));
    expect(revokes).toHaveLength(2);
    for (const sql of revokes) expect(sql).toMatch(/recipient_name = ''/);
});

import fs from 'node:fs/promises';
import path from 'node:path';
import prisma from '@/lib/prisma';

export async function purgeUser(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user || user.purgedAt) return { purged: false, already: true };
    const avatar = String(user.profile?.avatarUrl || '');
    if (avatar.startsWith('/api/uploads/image?file=')) {
        const file = new URL(`http://local${avatar}`).searchParams.get('file');
        if (file && /^[a-zA-Z0-9._-]+$/.test(file)) await fs.unlink(path.join(process.cwd(), 'public', 'uploads', 'courses', file)).catch(() => {});
    }
    const id = String(user.id);
    await prisma.$transaction(async (tx) => {
        await tx.learnerNote.deleteMany({ where: { userId } });
        await tx.course_reviews.updateMany({ where: { user_id: userId }, data: { review_text: null } });
        // Raw SQL deliberately keeps this purge compatible with an in-process
        // Prisma client generated immediately before the additive columns existed.
        await tx.$executeRaw`UPDATE certificates c JOIN enrollments e ON e.id = c.enrollment_id SET c.status = 'revoked', c.revoked_reason = 'HOLDER_PURGED', c.recipient_name = '' WHERE e.user_id = ${userId}`;
        // Path certificates have no enrolment; their holder is certificates.user_id.
        await tx.$executeRaw`UPDATE certificates SET status = 'revoked', revoked_reason = 'HOLDER_PURGED', recipient_name = '' WHERE user_id = ${userId}`;
        await tx.$executeRaw`UPDATE user_profiles SET first_name = NULL, last_name = NULL, phone = NULL, avatar_url = NULL, bio = NULL, headline = NULL, organization = NULL, position = NULL, expertise = NULL WHERE user_id = ${userId}`;
        await tx.$executeRaw`UPDATE users SET username = ${`purged-${id}`}, email = ${`purged-${id}@invalid`}, password_hash = '!', status = 'suspended', token_version = token_version + 1, purged_at = NOW(), deleted_at = COALESCE(deleted_at, NOW()) WHERE id = ${userId}`;
    });
    await prisma.$executeRaw`DELETE FROM user_auth_identities WHERE user_id = ${userId}`.catch(() => {});
    return { purged: true, already: false };
}

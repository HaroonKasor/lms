/**
 * Public projections of user rows for anonymous endpoints.
 *
 * Use the `select` objects in Prisma queries so private columns (password hash,
 * email, phone, status, login times) are never loaded, and map the row with
 * `toPublicUser` before it is serialized.
 */

/** Columns a public user card may read. */
export const PUBLIC_USER_SELECT = {
    id: true,
    username: true,
    profile: { select: { firstName: true, lastName: true, avatarUrl: true, headline: true } },
};

/** Columns a public instructor profile may read. */
export const PUBLIC_INSTRUCTOR_SELECT = {
    id: true,
    username: true,
    deletedAt: true,
    profile: { select: { firstName: true, lastName: true, avatarUrl: true, headline: true, bio: true, expertise: true } },
};

/** Display name: profile name, else a neutral public label. */
export function publicUserName(user) {
    const profile = user?.profile || {};
    return [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || 'ผู้เรียน';
}

/** Maps a user row to `{ id, name, avatarUrl, headline }`, or null without a row. */
export function toPublicUser(user) {
    if (!user) return null;
    return {
        id: Number(user.id),
        name: publicUserName(user),
        avatarUrl: user.profile?.avatarUrl || null,
        headline: user.profile?.headline || null,
    };
}

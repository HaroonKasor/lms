// Demo accounts that admin actions must not delete, purge or demote.
// Production: only the env lists (DEMO_PROTECTED_USERNAMES / _EMAILS).
// Non-production (QA round 2 F4): also every seeded `demo-*` account, so
// local QA cannot break the shared fixtures even with the env lists unset.

function list(raw) {
    return String(raw || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

export function isDemoProtectedUser(user, env = process.env) {
    const username = String(user?.username || '').trim().toLowerCase();
    const email = String(user?.email || '').trim().toLowerCase();
    if (username && list(env.DEMO_PROTECTED_USERNAMES).includes(username)) return true;
    if (email && list(env.DEMO_PROTECTED_EMAILS).includes(email)) return true;
    if (String(env.NODE_ENV || '').toLowerCase() === 'production') return false;
    return /^demo-[a-z0-9-]+$/.test(username);
}

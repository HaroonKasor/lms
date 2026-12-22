import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { getUserAuthProviderMapByUserIds } from '@/lib/server/user-auth-identities';
import { profileProjection } from '@/lib/server/account';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

const fields = new Set(['firstName', 'lastName', 'phone', 'organization', 'position', 'displayName']);
const CONTROL = /[\u0000-\u001f\u007f]/;
function invalid(field) { return codedError(400, 'INVALID_PROFILE', 'Invalid profile field.', field); }
async function current(uid) {
    const user = await prisma.user.findUnique({ where: { id: uid }, include: { profile: true, notificationPreferences: true } });
    const providers = await getUserAuthProviderMapByUserIds([uid]);
    // display_name via raw SQL: works on a Prisma client generated before the column.
    const [row] = await prisma.$queryRaw`SELECT display_name AS displayName FROM user_profiles WHERE user_id = ${uid}`;
    if (user) user.profile = { ...(user.profile || {}), displayName: row?.displayName || null };
    return { user, providers: providers.get(Number(uid)) || [] };
}
export async function GET(request) {
    const { session, response } = await requireSession(request); if (response) return response;
    const { user, providers } = await current(session.uid); if (!user) return codedError(401, 'UNAUTHORIZED', 'Unauthorized.');
    return NextResponse.json({ profile: profileProjection(user, providers, user.notificationPreferences) });
}
export async function PATCH(request) {
    const { session, response } = await requireSession(request); if (response) return response;
    const rate = takeRateLimitToken({ key: `profile:${session.uid}`, windowMs: 60_000, maxAttempts: 20 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const parsed = await readJsonBody(request); if (parsed.response) return parsed.response.status === 413 ? parsed.response : codedError(400, 'INVALID_JSON', 'Invalid JSON body.');
    const body = parsed.data;
    if (!body || Array.isArray(body) || typeof body !== 'object') return invalid('body');
    for (const [key, value] of Object.entries(body)) {
        if (!fields.has(key) || typeof value !== 'string') return invalid(key);
        const max = key === 'phone' ? 20 : key === 'firstName' || key === 'lastName' || key === 'displayName' ? 100 : 120;
        if (value.trim().length > max || CONTROL.test(value)) return invalid(key);
    }
    if (!Object.keys(body).length) return invalid('body');
    const { displayName, ...rest } = body;
    const data = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim() || null]));
    await prisma.userProfile.upsert({ where: { userId: session.uid }, update: data, create: { userId: session.uid, ...data } });
    if (displayName !== undefined) await prisma.$executeRaw`UPDATE user_profiles SET display_name = ${displayName.trim() || null} WHERE user_id = ${session.uid}`;
    const { user, providers } = await current(session.uid);
    return NextResponse.json({ profile: profileProjection(user, providers, user.notificationPreferences) });
}

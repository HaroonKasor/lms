import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/session';
import { getTrustedRequestIp } from '@/lib/request-ip';
import { isSessionRevoked } from '@/lib/server/session-revocation';
import { shadowSessionDecision } from '@/lib/rbac/shadow-server';
import {
    ensureDefaultOrganization,
    isUserActive,
    listUserRoleCodes,
    mapRoleCodesToSessionRole,
} from '@/lib/server/enterprise-context';

async function buildSessionFromToken(token) {
    if (!token) return null;

    const payload = await verifySessionToken(token);
    const uid = Number(payload?.uid);
    if (!Number.isInteger(uid) || uid <= 0) return null;

    const organizationId = await ensureDefaultOrganization();
    const user = await prisma.user.findUnique({ where: { id: uid } });
    if (!user || !isUserActive(user.status)) {
        return null;
    }
    // Pre-tokenVersion deployments produced no `tv`; that is version zero.
    if (Number(payload?.tv ?? 0) !== Number(user.tokenVersion ?? 0)) return null;
    // A logged-out sign-in stays dead even with a copied cookie (P7-BUG-001).
    if (await isSessionRevoked(payload?.sid)) return null;

    const roleCodes = await listUserRoleCodes(user.id, organizationId);
    const role = mapRoleCodesToSessionRole(roleCodes);
    return {
        uid: user.id,
        organizationId,
        role,
        isAdmin: role === 'admin',
        user: {
            id: user.id,
            username: user.username || '',
            email: user.email || '',
            status: user.status || '',
        },
    };
}

export async function getRequestSession(request) {
    const token = request?.cookies?.get(SESSION_COOKIE_NAME)?.value;
    return buildSessionFromToken(token);
}

export async function getCookieStoreSession(cookieStore) {
    const token = cookieStore?.get(SESSION_COOKIE_NAME)?.value;
    return buildSessionFromToken(token);
}

export async function requireSession(request, options = {}) {
    const requireAdmin = Boolean(options.requireAdmin);
    const allowInstructor = Boolean(options.allowInstructor);
    const session = await getRequestSession(request);
    if (!session) {
        shadowSessionDecision(request, null, false);
        return {
            session: null,
            response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
        };
    }
    const isInstructor = String(session?.role || '').toLowerCase() === 'instructor';
    if (requireAdmin && !session.isAdmin && !(allowInstructor && isInstructor)) {
        shadowSessionDecision(request, session, false);
        return {
            session: null,
            response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
        };
    }
    // RBAC shadow mode (RBAC_SHADOW=1): log-only, never changes the answer.
    shadowSessionDecision(request, session, true);
    return { session, response: null };
}

export function getRequestIp(request) {
    return getTrustedRequestIp(request);
}

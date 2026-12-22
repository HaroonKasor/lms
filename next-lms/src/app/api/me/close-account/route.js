import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from '@/lib/session';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
export async function POST(request) { const { session, response } = await requireSession(request); if (response) return response; const rate = takeRateLimitToken({ key: `close-account:${session.uid}`, windowMs: 3_600_000, maxAttempts: 5 }); if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.'); const parsed = await readJsonBody(request); const body = parsed.data || {}; const user = await prisma.user.findUnique({ where: { id: session.uid }, select: { passwordHash: true } }); if (user?.passwordHash ? !(typeof body.password === 'string' && await verifyPassword(body.password, user.passwordHash)) : body.confirmText !== 'ปิดบัญชี') return codedError(400, user?.passwordHash ? 'WRONG_PASSWORD' : 'INVALID_CONFIRMATION', 'Confirmation failed.'); await prisma.user.update({ where: { id: session.uid }, data: { status: 'closed', tokenVersion: { increment: 1 } } }); /* One closed state (QA round 4 R4-2): only /api/admin/users/:id/reopen can reopen it. */ writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'CLOSE', entity: 'USER', entityId: session.uid, message: 'Account closed' }).catch(() => {}); const result = NextResponse.json({ ok: true }); result.cookies.set(SESSION_COOKIE_NAME, '', { ...getSessionCookieOptions(0), maxAge: 0, expires: new Date(0) }); return result; }

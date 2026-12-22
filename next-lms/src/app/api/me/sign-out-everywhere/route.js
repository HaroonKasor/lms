import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from '@/lib/session';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
export async function POST(request) { const { session, response } = await requireSession(request); if (response) return response; const rate = takeRateLimitToken({ key: `sign-out-everywhere:${session.uid}`, windowMs: 60_000, maxAttempts: 10 }); if (!rate.allowed) return NextResponse.json({ error: { code: 'RATE_LIMITED' } }, { status: 429 }); await prisma.user.update({ where: { id: session.uid }, data: { tokenVersion: { increment: 1 } } }); const result = NextResponse.json({ ok: true }); result.cookies.set(SESSION_COOKIE_NAME, '', { ...getSessionCookieOptions(0), maxAge: 0, expires: new Date(0) }); return result; }

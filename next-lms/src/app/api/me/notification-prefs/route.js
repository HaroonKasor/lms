import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
const keys = ['courseReminders', 'certificateIssued', 'newCourseAnnouncements'];
const map = (row) => ({ courseReminders: row?.courseReminders ?? true, certificateIssued: row?.certificateIssued ?? true, newCourseAnnouncements: row?.newCourseAnnouncements ?? true });
export async function GET(request) { const { session, response } = await requireSession(request); if (response) return response; return NextResponse.json({ prefs: map(await prisma.userNotificationPreference.findUnique({ where: { userId: session.uid } })) }); }
export async function PUT(request) { const { session, response } = await requireSession(request); if (response) return response; const rate = takeRateLimitToken({ key: `notification-prefs:${session.uid}`, windowMs: 60_000, maxAttempts: 20 }); if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.'); const parsed = await readJsonBody(request); if (parsed.response?.status === 413) return parsed.response; const body = parsed.data; if (parsed.response || !body || Array.isArray(body) || Object.keys(body).some((k) => !keys.includes(k) || typeof body[k] !== 'boolean')) return codedError(400, 'INVALID_PREFS', 'Invalid notification preferences.'); const row = await prisma.userNotificationPreference.upsert({ where: { userId: session.uid }, update: body, create: { userId: session.uid, ...body } }); return NextResponse.json({ prefs: map(row) }); }

import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
function limit(request) { const rate = takeRateLimitToken({ key: `help:${getRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 120 }); return rate.allowed ? null : codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) }); }
export async function GET(request) { const blocked = limit(request); if (blocked) return blocked; const categories = await prisma.helpCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { _count: { select: { articles: { where: { published: true } } } } } }); return NextResponse.json({ categories: categories.map((item) => ({ slug: item.slug, title: item.title, iconKey: item.iconKey, order: item.sortOrder, articleCount: item._count.articles })), manualUrl: String(process.env.HELP_MANUAL_URL || '').trim() || null }); }

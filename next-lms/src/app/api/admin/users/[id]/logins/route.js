import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { userAgentFamily } from '@/lib/server/login-events';
import { hashPiiValue } from '@/lib/server/pii';

export async function GET(request, { params }) {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const id = Number((await params).id); if (!Number.isInteger(id) || id < 1) return codedError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้');
    const query = new URL(request.url).searchParams; const page = parsePositiveInt(query.get('page'), { fallback: 1, max: 10000 }); const pageSize = parsePositiveInt(query.get('pageSize'), { fallback: 20, max: 100 });
    if (page.error || pageSize.error) return codedError(400, 'INVALID_PAGINATION', 'รูปแบบหน้าข้อมูลไม่ถูกต้อง');
    const [items, total] = await Promise.all([prisma.loginEvent.findMany({ where: { userId: id }, orderBy: { occurredAt: 'desc' }, skip: (page.value - 1) * pageSize.value, take: pageSize.value, select: { occurredAt: true, ipHash: true, userAgent: true, provider: true } }), prisma.loginEvent.count({ where: { userId: id } })]);
    return NextResponse.json({ items: items.map((event) => ({ occurredAt: event.occurredAt, /* The stored IP hash is unsalted (an IPv4 can be brute-forced), so only a keyed reference is shown: stable per network, not reversible (QA round 4). */ networkRef: event.ipHash ? hashPiiValue(event.ipHash).slice(0, 10) : null, userAgentFamily: userAgentFamily(event.userAgent), provider: event.provider || null })), page: page.value, pageSize: pageSize.value, total });
}

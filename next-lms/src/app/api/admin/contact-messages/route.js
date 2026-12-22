import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';

const topics = new Set(['general', 'organization', 'technical', 'certificate', 'pdpa']); const statuses = new Set(['new', 'handled']);
export async function GET(request) {
    const { response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const params = new URL(request.url).searchParams; const topic = String(params.get('topic') || '').trim(); const status = String(params.get('status') || '').trim();
    const page = parsePositiveInt(params.get('page'), { fallback: 1, max: 10_000, field: 'page' }); const pageSize = parsePositiveInt(params.get('pageSize'), { fallback: 25, max: 100, field: 'pageSize' });
    if ((topic && !topics.has(topic)) || (status && !statuses.has(status))) return codedError(400, 'INVALID_QUERY', 'Invalid contact filter.');
    if (page.error || pageSize.error) return codedError(400, 'INVALID_PAGINATION', 'Invalid page or pageSize.', page.error || pageSize.error);
    const where = { ...(topic ? { topic } : {}), ...(status ? { status } : {}) };
    const [items, total] = await Promise.all([prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page.value - 1) * pageSize.value, take: pageSize.value }), prisma.contactMessage.count({ where })]);
    return NextResponse.json({ items: items.map(({ ipHash, ...item }) => ({ ...item, id: Number(item.id) })), page: page.value, pageSize: pageSize.value, total });
}

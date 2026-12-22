import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';

export async function POST(request, { params }) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const id = Number((await params).id); if (!Number.isInteger(id) || id < 1) return codedError(404, 'NOT_FOUND', 'Contact message not found.');
    let body = {}; if (request.headers.get('content-type')?.includes('application/json')) { const parsed = await readJsonBody(request); if (parsed.response) return parsed.response.status === 413 ? parsed.response : codedError(400, 'INVALID_JSON', 'Invalid JSON body.'); body = parsed.data; }
    if (Object.keys(body).some((key) => key !== 'status') || (body.status !== undefined && body.status !== 'handled')) return codedError(400, 'INVALID_STATUS', 'Status must be handled.', 'status');
    const existing = await prisma.contactMessage.findUnique({ where: { id } }); if (!existing) return codedError(404, 'NOT_FOUND', 'Contact message not found.');
    if (existing.status === 'handled') return NextResponse.json({ item: { id: Number(existing.id), status: existing.status, handledAt: existing.handledAt } });
    const item = await prisma.contactMessage.update({ where: { id }, data: { status: 'handled', handledAt: new Date() } }); const organizationId = await ensureDefaultOrganization();
    await writeAdminAudit({ organizationId, actorUserId: session.uid, actorUsername: session.user?.username, actorEmail: session.user?.email, action: 'UPDATE', entity: 'CONTACT_MESSAGE', entityId: id, message: 'Marked contact message handled', severity: 'info', request: { path: `/api/admin/contact-messages/${id}/handled`, method: 'POST' }, details: { topic: existing.topic, from: existing.status, to: 'handled' } });
    return NextResponse.json({ item: { id: Number(item.id), status: item.status, handledAt: item.handledAt } });
}

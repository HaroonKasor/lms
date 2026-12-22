import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { readTemplateRequest, validateTemplateInput } from '@/lib/certificates/templates';
import { codedError } from '@/lib/server/api-errors';

// Non-numeric ids are 404s, never a Prisma 500 (QA round 2 F16).
function idFrom(params) { return /^\d{1,15}$/.test(String(params?.id || '')) ? Number(params.id) : null; }
const notFound = () => codedError(404, 'NOT_FOUND', 'Template not found.');
function map(template) { return { ...template, id: Number(template.id) }; }
export async function GET(request, { params }) {
    const { response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const id = idFrom(await params); if (id === null) return notFound();
    const template = await prisma.certificateTemplate.findUnique({ where: { id } });
    return template ? NextResponse.json({ template: map(template) }) : codedError(404, 'NOT_FOUND', 'Template not found.');
}
export async function PATCH(request, { params }) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const id = idFrom(await params); if (id === null) return notFound(); const existing = await prisma.certificateTemplate.findUnique({ where: { id } }); if (!existing) return codedError(404, 'NOT_FOUND', 'Template not found.');
    const parsed = await readTemplateRequest(request); const validated = parsed.error ? { error: parsed.error } : validateTemplateInput(parsed.input, { partial: true });
    if (validated.error === 'too_large') return codedError(413, 'PAYLOAD_TOO_LARGE', 'Invalid certificate template.', validated.error);
    if (validated.error || !Object.keys(validated.data || {}).length) return codedError(400, 'INVALID_TEMPLATE', 'Invalid certificate template.', validated.error || 'body');
    const data = { ...validated.data, version: { increment: 1 } };
    const template = await prisma.$transaction(async (tx) => { if (data.isDefault) await tx.certificateTemplate.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } }); return tx.certificateTemplate.update({ where: { id }, data }); });
    await writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'UPDATE', entity: 'CERTIFICATE_TEMPLATE', entityId: id, message: 'Updated certificate template' });
    return NextResponse.json({ template: map(template) });
}
export async function DELETE(request, { params }) {
    const { session, response } = await requireSession(request, { requireAdmin: true }); if (response) return response;
    const id = idFrom(await params); if (id === null) return notFound(); const template = await prisma.certificateTemplate.findUnique({ where: { id }, select: { id: true, isDefault: true } }); if (!template) return codedError(404, 'NOT_FOUND', 'Template not found.');
    if (template.isDefault) return codedError(409, 'DEFAULT_TEMPLATE', 'The default template cannot be deleted.');
    await prisma.certificateTemplate.delete({ where: { id } });
    await writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'DELETE', entity: 'CERTIFICATE_TEMPLATE', entityId: id, message: 'Deleted certificate template' });
    return NextResponse.json({ ok: true });
}

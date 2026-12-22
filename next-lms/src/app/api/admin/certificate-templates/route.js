import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { readTemplateRequest, validateTemplateInput } from '@/lib/certificates/templates';
import { codedError } from '@/lib/server/api-errors';

export const runtime = 'nodejs';

function map(template) {
    return { ...template, id: Number(template.id), createdById: template.createdById == null ? null : Number(template.createdById) };
}

export async function GET(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (response) return response;
    if (!session.isAdmin) {
        // Instructors pick a template for their course (4b item 11): read-only,
        // names only. Creating, editing and binding rules are unchanged.
        const items = await prisma.certificateTemplate.findMany({ select: { id: true, name: true, isDefault: true }, orderBy: { id: 'asc' } });
        return NextResponse.json({ items: items.map((item) => ({ id: Number(item.id), name: item.name, isDefault: item.isDefault })) });
    }
    return NextResponse.json({ items: (await prisma.certificateTemplate.findMany({ orderBy: { id: 'asc' } })).map(map) });
}

export async function POST(request) {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const parsed = await readTemplateRequest(request);
    const validated = parsed.error ? { error: parsed.error } : validateTemplateInput(parsed.input);
    if (validated.error) return codedError(validated.error === 'too_large' ? 413 : 400, validated.error === 'too_large' ? 'PAYLOAD_TOO_LARGE' : 'INVALID_TEMPLATE', 'Invalid certificate template.', validated.error);
    const data = validated.data;
    const template = await prisma.$transaction(async (tx) => {
        if (data.isDefault) await tx.certificateTemplate.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
        return tx.certificateTemplate.create({ data: { ...data, createdById: session.uid } });
    });
    await writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'CREATE', entity: 'CERTIFICATE_TEMPLATE', entityId: template.id, message: 'Created certificate template' });
    return NextResponse.json({ template: map(template) }, { status: 201 });
}

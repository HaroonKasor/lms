import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';

export async function PUT(request, { params }) {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const courseId = Number((await params).id);
    const parsed = await readJsonBody(request);
    if (parsed.response?.status === 413) return parsed.response;
    if (parsed.response || !parsed.data || Array.isArray(parsed.data) || !Object.hasOwn(parsed.data, 'templateId') || (parsed.data.templateId !== null && (!Number.isInteger(parsed.data.templateId) || parsed.data.templateId < 1))) return codedError(400, 'INVALID_TEMPLATE', 'templateId must be a positive integer or null.', 'templateId');
    const organizationId = await ensureDefaultOrganization();
    const course = await prisma.course.findFirst({ where: { id: courseId, organization_id: organizationId }, select: { id: true } });
    if (!course) return codedError(404, 'NOT_FOUND', 'Course not found.');
    if (parsed.data.templateId !== null && !await prisma.certificateTemplate.findUnique({ where: { id: parsed.data.templateId }, select: { id: true } })) return codedError(400, 'INVALID_TEMPLATE', 'Template not found.', 'templateId');
    await prisma.course.update({ where: { id: courseId }, data: { certificateTemplateId: parsed.data.templateId } });
    await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'BIND', entity: 'CERTIFICATE_TEMPLATE', entityId: parsed.data.templateId, message: 'Bound certificate template to course', details: { courseId } });
    return NextResponse.json({ ok: true, templateId: parsed.data.templateId });
}

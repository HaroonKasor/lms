import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { questionnaireError } from '@/lib/questionnaire/errors';
import { getQuestionnaire, mapQuestionnaire, parseId, questionnaireAccess } from '@/lib/questionnaire/service';

export async function POST(request, { params }) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return questionnaireError(401, 'UNAUTHORIZED');
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    try {
        const organizationId = await ensureDefaultOrganization();
        const source = await getQuestionnaire(id, organizationId, { includeDisabled: true });
        if (!source) return questionnaireError(404, 'NOT_FOUND');
        const access = await questionnaireAccess({ questionnaire: source, session: auth.session, organizationId });
        if (!access.read) return questionnaireError(404, 'NOT_FOUND');
        if (!access.write) return questionnaireError(403, 'FORBIDDEN');
        const copy = await prisma.questionnaire.create({
            data: {
                organization_id: BigInt(organizationId),
                createdById: BigInt(auth.session.uid),
                title: `สำเนา – ${source.title}`.slice(0, 200),
                enabled: false,
                requiredForCertificate: source.requiredForCertificate,
                sections: {
                    create: source.sections.map((section) => ({
                        title: section.title,
                        order: section.order,
                        questions: {
                            create: section.questions.map((question) => ({
                                type: question.type,
                                text: question.text,
                                required: question.required,
                                order: question.order,
                                scaleMinLabel: question.scaleMinLabel,
                                scaleMaxLabel: question.scaleMaxLabel,
                                options: question.type === 'CHOICE'
                                    ? { create: question.options.map((option) => ({ label: option.label, order: option.order })) }
                                    : undefined,
                            })),
                        },
                    })),
                },
            },
            include: {
                sections: {
                    orderBy: { order: 'asc' },
                    include: {
                        questions: {
                            orderBy: { order: 'asc' },
                            include: { options: { orderBy: { order: 'asc' } } },
                        },
                    },
                },
            },
        });
        await writeAdminAudit({ organizationId, actorUserId: auth.session.uid, action: 'DUPLICATE', entity: 'QUESTIONNAIRE', entityId: copy.id, message: 'Duplicated questionnaire' });
        return NextResponse.json({ questionnaire: mapQuestionnaire(copy) }, { status: 201 });
    } catch (error) {
        console.error('[admin/questionnaires/duplicate]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

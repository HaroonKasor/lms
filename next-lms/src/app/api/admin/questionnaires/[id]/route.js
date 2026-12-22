import { NextResponse } from 'next/server';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { questionnaireError } from '@/lib/questionnaire/errors';
import { getQuestionnaire, mapQuestionnaire, parseId, questionnaireAccess, STRUCTURE_INCLUDE, validateStructure } from '@/lib/questionnaire/service';

async function context(request, body = false) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response && !auth.session) return { response: questionnaireError(401, 'UNAUTHORIZED') };
    const role = String(auth.session?.role || '').toUpperCase();
    if (!auth.session || (!auth.session.isAdmin && role !== 'ADMIN' && role !== 'INSTRUCTOR')) {
        return { response: questionnaireError(auth.session ? 403 : 401, auth.session ? 'FORBIDDEN' : 'UNAUTHORIZED') };
    }
    const organizationId = await ensureDefaultOrganization();
    try {
        return { session: auth.session, organizationId, body: body ? await readJsonCapped(request, 256 * 1024) : null };
    } catch (error) {
        return { response: isBodyTooLarge(error) ? payloadTooLargeResponse() : questionnaireError(400, 'INVALID_JSON') };
    }
}

// Not visible → 404 like a missing id (no id oracle); visible but read-only
// (assigned instructor, not the creator) → 403 on writes (QA round 5 R5-2/R5-3).
async function owned(id, organizationId, session, { write = false } = {}) {
    const questionnaire = await getQuestionnaire(id, organizationId, { includeDisabled: true });
    if (!questionnaire) throw Object.assign(new Error('Not found'), { code: 'NOT_FOUND' });
    const access = await questionnaireAccess({ questionnaire, session, organizationId });
    if (!access.read) throw Object.assign(new Error('Not found'), { code: 'NOT_FOUND' });
    if (write && !access.write) throw Object.assign(new Error('Forbidden'), { code: 'FORBIDDEN' });
    return questionnaire;
}

function mapError(error) {
    const status = error?.code === 'NOT_FOUND' ? 404 : error?.code === 'FORBIDDEN' ? 403 : error?.code === 'ITEM_HAS_ANSWERS' ? 409 : 400;
    return questionnaireError(status, error?.code || 'INTERNAL_ERROR', error?.field);
}

export async function GET(request, { params }) {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    try {
        const questionnaire = await owned(id, ctx.organizationId, ctx.session);
        return NextResponse.json({ questionnaire: mapQuestionnaire(questionnaire) });
    } catch (error) {
        if (error?.code) return mapError(error);
        console.error('[admin/questionnaires/id/GET]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

export async function PUT(request, { params }) {
    const ctx = await context(request, true);
    if (ctx.response) return ctx.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    try {
        const existing = await owned(id, ctx.organizationId, ctx.session, { write: true });
        const data = validateStructure(ctx.body);
        const updated = await prisma.$transaction(async (tx) => {
            await tx.questionnaire.update({ where: { id: existing.id }, data: { title: data.title, enabled: data.enabled, requiredForCertificate: data.requiredForCertificate } });
            const existingSections = await tx.questionnaireSection.findMany({ where: { questionnaireId: existing.id }, include: { questions: { include: { options: true } } } });
            const retainedSectionIds = [];
            const retainedQuestionIds = [];
            for (let sectionIndex = 0; sectionIndex < data.sections.length; sectionIndex += 1) {
                const section = data.sections[sectionIndex];
                const current = section.id ? existingSections.find((item) => Number(item.id) === section.id) : null;
                const savedSection = current
                    ? await tx.questionnaireSection.update({ where: { id: current.id }, data: { title: section.title, order: sectionIndex + 1 } })
                    : await tx.questionnaireSection.create({ data: { questionnaireId: existing.id, title: section.title, order: sectionIndex + 1 } });
                retainedSectionIds.push(savedSection.id);
                const currentQuestions = current?.questions || [];
                for (let questionIndex = 0; questionIndex < section.questions.length; questionIndex += 1) {
                    const question = section.questions[questionIndex];
                    const currentQuestion = question.id ? currentQuestions.find((item) => Number(item.id) === question.id) : null;
                    if (currentQuestion && currentQuestion.type !== question.type) {
                        const answerCount = await tx.questionnaireAnswer.count({ where: { questionId: currentQuestion.id } });
                        if (answerCount) throw Object.assign(new Error('Question has answers'), { code: 'ITEM_HAS_ANSWERS' });
                    }
                    const savedQuestion = currentQuestion
                        ? await tx.questionnaireQuestion.update({ where: { id: currentQuestion.id }, data: { type: question.type, text: question.text, required: question.required, order: questionIndex + 1, scaleMinLabel: question.scaleMinLabel, scaleMaxLabel: question.scaleMaxLabel, deletedAt: null } })
                        : await tx.questionnaireQuestion.create({ data: { sectionId: savedSection.id, type: question.type, text: question.text, required: question.required, order: questionIndex + 1, scaleMinLabel: question.scaleMinLabel, scaleMaxLabel: question.scaleMaxLabel } });
                    retainedQuestionIds.push(savedQuestion.id);
                    const currentOptions = currentQuestion?.options || [];
                    const retainedOptionIds = [];
                    for (let optionIndex = 0; optionIndex < question.options.length; optionIndex += 1) {
                        const option = question.options[optionIndex];
                        const currentOption = option.id ? currentOptions.find((item) => Number(item.id) === option.id) : null;
                        const savedOption = currentOption
                            ? await tx.questionnaireOption.update({ where: { id: currentOption.id }, data: { label: option.label, order: optionIndex + 1, deletedAt: null } })
                            : await tx.questionnaireOption.create({ data: { questionId: savedQuestion.id, label: option.label, order: optionIndex + 1 } });
                        retainedOptionIds.push(savedOption.id);
                    }
                    for (const oldOption of currentOptions) {
                        if (!retainedOptionIds.includes(oldOption.id)) {
                            const answerCount = await tx.questionnaireAnswer.count({ where: { optionId: oldOption.id } });
                            if (answerCount) await tx.questionnaireOption.update({ where: { id: oldOption.id }, data: { deletedAt: new Date() } });
                            else await tx.questionnaireOption.delete({ where: { id: oldOption.id } });
                        }
                    }
                }
                for (const oldQuestion of currentQuestions) {
                    if (!retainedQuestionIds.includes(oldQuestion.id)) {
                        const answerCount = await tx.questionnaireAnswer.count({ where: { questionId: oldQuestion.id } });
                        if (answerCount) await tx.questionnaireQuestion.update({ where: { id: oldQuestion.id }, data: { deletedAt: new Date() } });
                        else await tx.questionnaireQuestion.delete({ where: { id: oldQuestion.id } });
                    }
                }
            }
            for (const oldSection of existingSections) {
                if (!retainedSectionIds.includes(oldSection.id)) {
                    const hasAnswers = await tx.questionnaireAnswer.count({ where: { question: { sectionId: oldSection.id } } });
                    if (hasAnswers) {
                        await tx.questionnaireQuestion.updateMany({ where: { sectionId: oldSection.id }, data: { deletedAt: new Date() } });
                    } else {
                        await tx.questionnaireSection.delete({ where: { id: oldSection.id } });
                    }
                }
            }
            return tx.questionnaire.findFirst({ where: { id: existing.id }, include: STRUCTURE_INCLUDE });
        });
        await writeAdminAudit({ organizationId: ctx.organizationId, actorUserId: ctx.session.uid, action: 'UPDATE', entity: 'QUESTIONNAIRE', entityId: existing.id, message: 'Updated questionnaire' });
        return NextResponse.json({ questionnaire: mapQuestionnaire(updated) });
    } catch (error) {
        if (error?.code) return mapError(error);
        console.error('[admin/questionnaires/id/PUT]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

export async function PATCH(request, { params }) {
    const ctx = await context(request, true);
    if (ctx.response) return ctx.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    try {
        // Ownership first, then the body: a caller who cannot see the id learns nothing (R5-3).
        const existing = await owned(id, ctx.organizationId, ctx.session, { write: true });
        if (!ctx.body || typeof ctx.body !== 'object' || Object.keys(ctx.body).some((key) => !['enabled', 'requiredForCertificate'].includes(key)) || !Object.keys(ctx.body).length || Object.values(ctx.body).some((value) => typeof value !== 'boolean')) {
            return questionnaireError(400, 'INVALID_PATCH');
        }
        const updated = await prisma.questionnaire.update({ where: { id: existing.id }, data: ctx.body, include: STRUCTURE_INCLUDE });
        await writeAdminAudit({ organizationId: ctx.organizationId, actorUserId: ctx.session.uid, action: 'UPDATE', entity: 'QUESTIONNAIRE', entityId: existing.id, message: 'Updated questionnaire settings' });
        return NextResponse.json({ questionnaire: mapQuestionnaire(updated) });
    } catch (error) {
        if (error?.code) return mapError(error);
        console.error('[admin/questionnaires/id/PATCH]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

export async function DELETE(request, { params }) {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    try {
        const existing = await owned(id, ctx.organizationId, ctx.session, { write: true });
        const responseCount = await prisma.questionnaireResponse.count({ where: { questionnaireId: existing.id } });
        await prisma.$transaction([
            prisma.questionnaire.update({ where: { id: existing.id }, data: { deletedAt: new Date(), enabled: false } }),
            prisma.course.updateMany({ where: { questionnaireId: existing.id }, data: { questionnaireId: null } }),
        ]);
        await writeAdminAudit({ organizationId: ctx.organizationId, actorUserId: ctx.session.uid, action: 'DELETE', entity: 'QUESTIONNAIRE', entityId: existing.id, message: 'Deleted questionnaire' });
        return NextResponse.json({ ok: true, responseCount });
    } catch (error) {
        if (error?.code) return mapError(error);
        console.error('[admin/questionnaires/id/DELETE]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

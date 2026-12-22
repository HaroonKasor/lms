import prisma from '@/lib/prisma';
import { questionnaireException } from './errors';

const TYPES = new Set(['SCALE', 'CHOICE', 'TEXT']);

/**
 * What the caller may do with one questionnaire (QA round 5 R5-1/R5-2/R5-3).
 * - Admin: read and write; results from every course (courseIds = null).
 * - Creator: read and write.
 * - Assigned instructor of a course that uses it: read only (a shared
 *   questionnaire is never edited or deleted by a co-assigned instructor).
 * - Anyone else: not visible. Callers answer 404, the same as a missing id,
 *   so ids cannot be probed.
 * Outside admin, results are limited to the courses the caller teaches.
 */
export async function questionnaireAccess({ questionnaire, session, organizationId, db = prisma }) {
    if (isAdmin(session)) return { read: true, write: true, courseIds: null };
    const taught = await db.course.findMany({
        where: { questionnaireId: questionnaire.id, organization_id: organizationId, course_instructors: { some: { userId: session.uid, organization_id: organizationId } } },
        select: { id: true },
    });
    const courseIds = taught.map((course) => course.id);
    const creator = Number(questionnaire.createdById) === Number(session.uid);
    return { read: creator || courseIds.length > 0, write: creator, courseIds };
}

export function isAdmin(session) {
    return Boolean(session?.isAdmin || String(session?.role || '').toUpperCase() === 'ADMIN');
}

function strictBoolean(value, field, fallback = false) {
    if (value === undefined) return fallback;
    if (typeof value !== 'boolean') throw questionnaireException('INVALID_STRUCTURE', 'ค่าต้องเป็น boolean', field);
    return value;
}

function strictId(value, field) {
    if (value === undefined || value === null) return null;
    if (!Number.isSafeInteger(value) || value <= 0) throw questionnaireException('INVALID_STRUCTURE', 'รหัสต้องเป็นจำนวนเต็มบวก', field);
    return value;
}

export function parseId(value) {
    if (!/^\d+$/.test(String(value ?? ''))) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function text(value, max, { required = false } = {}) {
    if (typeof value !== 'string') return null;
    const result = value.trim();
    if ((required && !result) || result.length > max) return null;
    return result;
}

export function validateStructure(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw questionnaireException('INVALID_STRUCTURE', 'โครงสร้างแบบสอบถามไม่ถูกต้อง');
    }
    const title = text(input.title, 200, { required: true });
    if (!title) throw questionnaireException('INVALID_TITLE', 'ชื่อแบบสอบถามต้องมี 1-200 ตัวอักษร', 'title');
    if (!Array.isArray(input.sections) || input.sections.length < 1) {
        throw questionnaireException('TOO_FEW_SECTIONS', 'ต้องมีอย่างน้อย 1 ส่วน', 'sections');
    }
    if (input.sections.length > 20) {
        throw questionnaireException('TOO_MANY_SECTIONS', 'มีส่วนได้ไม่เกิน 20 ส่วน', 'sections');
    }
    let questionCount = 0;
    const sections = input.sections.map((section, sectionIndex) => {
        const sectionTitle = text(section?.title, 200);
        if (sectionTitle === null) throw questionnaireException('INVALID_STRUCTURE', 'ชื่อส่วนต้องไม่เกิน 200 ตัวอักษร', `sections.${sectionIndex}.title`);
        if (!Array.isArray(section.questions)) throw questionnaireException('INVALID_STRUCTURE', 'รายการคำถามไม่ถูกต้อง', `sections.${sectionIndex}.questions`);
        const questions = section.questions.map((question, questionIndex) => {
            questionCount += 1;
            if (questionCount > 50) throw questionnaireException('TOO_MANY_QUESTIONS', 'มีคำถามได้ไม่เกิน 50 ข้อ', 'sections');
            const type = question?.type;
            if (!TYPES.has(type)) throw questionnaireException('INVALID_QUESTION', 'ประเภทคำถามไม่ถูกต้อง', `sections.${sectionIndex}.questions.${questionIndex}.type`);
            const questionText = text(question?.text, 500, { required: true });
            if (!questionText) throw questionnaireException('INVALID_QUESTION', 'ข้อความคำถามต้องมี 1-500 ตัวอักษร', `sections.${sectionIndex}.questions.${questionIndex}.text`);
            const required = strictBoolean(question.required, `sections.${sectionIndex}.questions.${questionIndex}.required`);
            let scaleMinLabel = question.scaleMinLabel == null ? null : text(question.scaleMinLabel, 40);
            let scaleMaxLabel = question.scaleMaxLabel == null ? null : text(question.scaleMaxLabel, 40);
            if (question.scaleMinLabel != null && scaleMinLabel === null) throw questionnaireException('INVALID_SCALE_LABEL', 'ป้ายกำกับต้องไม่เกิน 40 ตัวอักษร', `sections.${sectionIndex}.questions.${questionIndex}.scaleMinLabel`);
            if (question.scaleMaxLabel != null && scaleMaxLabel === null) throw questionnaireException('INVALID_SCALE_LABEL', 'ป้ายกำกับต้องไม่เกิน 40 ตัวอักษร', `sections.${sectionIndex}.questions.${questionIndex}.scaleMaxLabel`);
            if (type !== 'SCALE') {
                scaleMinLabel = null;
                scaleMaxLabel = null;
            }
            let options = [];
            if (type === 'CHOICE') {
                if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 10) {
                    throw questionnaireException('INVALID_OPTIONS', 'ตัวเลือกต้องมี 2-10 รายการ', `sections.${sectionIndex}.questions.${questionIndex}.options`);
                }
                options = question.options.map((option, optionIndex) => {
                    const label = text(option?.label, 200, { required: true });
                    if (!label) throw questionnaireException('INVALID_OPTIONS', 'ตัวเลือกต้องมี 1-200 ตัวอักษร', `sections.${sectionIndex}.questions.${questionIndex}.options.${optionIndex}.label`);
                    return { id: strictId(option.id, `sections.${sectionIndex}.questions.${questionIndex}.options.${optionIndex}.id`), label };
                });
            } else if (question.options !== undefined && !Array.isArray(question.options)) {
                throw questionnaireException('INVALID_OPTIONS', 'ตัวเลือกไม่ถูกต้อง', `sections.${sectionIndex}.questions.${questionIndex}.options`);
            }
            return { id: strictId(question.id, `sections.${sectionIndex}.questions.${questionIndex}.id`), type, text: questionText, required, scaleMinLabel, scaleMaxLabel, options };
        });
        return { id: strictId(section.id, `sections.${sectionIndex}.id`), title: sectionTitle, questions };
    });
    return {
        title,
        enabled: strictBoolean(input.enabled, 'enabled'),
        requiredForCertificate: strictBoolean(input.requiredForCertificate, 'requiredForCertificate'),
        sections,
    };
}

export const STRUCTURE_INCLUDE = {
    courses: { select: { id: true } },
    sections: {
        orderBy: { order: 'asc' },
        include: {
            questions: {
                where: { deletedAt: null },
                orderBy: { order: 'asc' },
                include: { options: { where: { deletedAt: null }, orderBy: { order: 'asc' } } },
            },
        },
    },
};

export function mapQuestionnaire(item) {
    if (!item) return null;
    return {
        id: Number(item.id),
        title: item.title,
        enabled: item.enabled,
        requiredForCertificate: item.requiredForCertificate,
        updatedAt: item.updatedAt,
        courseIds: (item.courses || []).map((course) => Number(course.id)),
        sections: (item.sections || []).map((section) => ({
            id: Number(section.id),
            title: section.title,
            order: section.order,
            questions: (section.questions || []).map((question) => ({
                id: Number(question.id),
                type: question.type,
                text: question.text,
                required: question.required,
                order: question.order,
                scaleMinLabel: question.scaleMinLabel,
                scaleMaxLabel: question.scaleMaxLabel,
                options: (question.options || []).map((option) => ({
                    id: Number(option.id), label: option.label, order: option.order,
                })),
            })),
        })),
    };
}

export async function getQuestionnaire(id, organizationId, { includeDisabled = false } = {}) {
    return prisma.questionnaire.findFirst({
        where: { id: BigInt(id), organization_id: BigInt(organizationId), deletedAt: null, ...(includeDisabled ? {} : { enabled: true }) },
        include: STRUCTURE_INCLUDE,
    });
}

export async function createQuestionnaire(tx, organizationId, userId, input) {
    const data = validateStructure(input);
    return tx.questionnaire.create({
        data: {
            organization_id: BigInt(organizationId),
            createdById: BigInt(userId),
            title: data.title,
            enabled: data.enabled,
            requiredForCertificate: data.requiredForCertificate,
            sections: {
                create: data.sections.map((section, si) => ({
                    title: section.title,
                    order: si + 1,
                    questions: {
                        create: section.questions.map((question, qi) => ({
                            type: question.type, text: question.text, required: question.required,
                            order: qi + 1, scaleMinLabel: question.scaleMinLabel, scaleMaxLabel: question.scaleMaxLabel,
                            options: question.type === 'CHOICE' ? { create: question.options.map((option, oi) => ({ label: option.label, order: oi + 1 })) } : undefined,
                        })),
                    },
                })),
            },
        },
        include: STRUCTURE_INCLUDE,
    });
}

export function flattenQuestions(questionnaire) {
    return (questionnaire?.sections || []).flatMap((section) => section.questions || []);
}

export async function submitQuestionnaire({ questionnaire, courseId, userId, enrollmentId, answers }) {
    if (!Array.isArray(answers) || answers.length > 50) throw questionnaireException('INVALID_ANSWERS', 'คำตอบต้องเป็นรายการไม่เกิน 50 รายการ', 'answers');
    const questions = flattenQuestions(questionnaire);
    const byId = new Map(questions.map((question) => [String(question.id), question]));
    const seen = new Set();
    const normalized = [];
    for (const answer of answers) {
        const questionId = parseId(answer?.questionId);
        if (!questionId || !byId.has(String(questionId))) throw questionnaireException('INVALID_QUESTION', 'ไม่พบคำถามที่ระบุ', 'questionId');
        if (seen.has(questionId)) throw questionnaireException('DUPLICATE_QUESTION', 'ห้ามตอบคำถามซ้ำ', 'questionId');
        seen.add(questionId);
        const question = byId.get(String(questionId));
        const hasScale = answer.scaleValue !== undefined;
        const hasOption = answer.optionId !== undefined;
        const hasText = answer.textValue !== undefined;
        if ((question.type === 'SCALE' && (!hasScale || hasOption || hasText))
            || (question.type === 'CHOICE' && (!hasOption || hasScale || hasText))
            || (question.type === 'TEXT' && (!hasText || hasScale || hasOption))) {
            throw questionnaireException('INVALID_ANSWER_TYPE', 'ชนิดคำตอบไม่ตรงกับคำถาม', 'questionId');
        }
        const row = { questionId: BigInt(question.id), questionText: question.text, questionType: question.type, scaleValue: null, optionId: null, textValue: null };
        if (question.type === 'SCALE') {
            if (!Number.isInteger(answer.scaleValue) || answer.scaleValue < 1 || answer.scaleValue > 5) throw questionnaireException('INVALID_SCALE_VALUE', 'คะแนนต้องเป็นจำนวนเต็ม 1-5', 'scaleValue');
            row.scaleValue = answer.scaleValue;
        } else if (question.type === 'CHOICE') {
            const optionId = parseId(answer.optionId);
            if (!optionId || !(question.options || []).some((option) => Number(option.id) === optionId)) throw questionnaireException('INVALID_OPTION', 'ตัวเลือกไม่ตรงกับคำถาม', 'optionId');
            row.optionId = BigInt(optionId);
        } else {
            if (typeof answer.textValue !== 'string' || answer.textValue.trim().length > 2000) throw questionnaireException('INVALID_TEXT', 'ข้อความต้องไม่เกิน 2,000 ตัวอักษร', 'textValue');
            row.textValue = answer.textValue.trim();
            if (question.required && !row.textValue) {
                const error = questionnaireException('REQUIRED_UNANSWERED', 'กรุณาตอบคำถามที่จำเป็นให้ครบ', String(question.id));
                error.missing = [Number(question.id)];
                throw error;
            }
        }
        normalized.push(row);
    }
    const missing = questions.filter((question) => question.required && !seen.has(Number(question.id))).map((question) => Number(question.id));
    if (missing.length) {
        const error = questionnaireException('REQUIRED_UNANSWERED', 'กรุณาตอบคำถามที่จำเป็นให้ครบ', String(missing[0]));
        error.missing = missing;
        throw error;
    }
    try {
        return await prisma.$transaction(async (tx) => {
            const response = await tx.questionnaireResponse.create({
                data: { questionnaireId: questionnaire.id, courseId: BigInt(courseId), userId: BigInt(userId), enrollmentId: enrollmentId ? BigInt(enrollmentId) : null },
            });
            await tx.questionnaireAnswer.createMany({
                data: normalized.map((answer) => ({ ...answer, responseId: response.id })),
            });
            return response;
        });
    } catch (error) {
        if (error?.code === 'P2002') throw questionnaireException('ALREADY_ANSWERED', 'คุณเคยตอบแบบสอบถามนี้แล้ว');
        throw error;
    }
}

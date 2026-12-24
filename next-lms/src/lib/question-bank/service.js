// Admin-side question bank service (phase4-question-bank.md §5).
// Admins reach every bank of the organisation; instructors only the banks they
// created (anything else answers 404 so ids cannot be probed).
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { canManageCourse } from '@/lib/course-authoring/service';
import { qbError } from './errors';
import { DIFFICULTIES, QUESTION_TYPES, REVIEW_MODES, STATUSES, isContentChange, validateBankInput, validateCategoryInput, validateQuestionInput } from './validate';
import { itemAnalysis } from './engine';
import { dbJson } from './db-json';
import { likeLiteral } from '@/lib/server/like';

export const MAX_QUIZ_QUESTIONS = 200;
const MAX_RULES = 20;
const MAX_FIXED = 100;

export const BANK_SELECT = { id: true, title: true, description: true, status: true, createdById: true, createdAt: true, updatedAt: true };
export const CATEGORY_SELECT = { id: true, bankId: true, name: true, sortOrder: true };
export const QUESTION_SELECT = {
    id: true, bankId: true, categoryId: true, type: true, difficulty: true, stem: true, mediaUrl: true, options: true,
    answerKey: true, explanation: true, points: true, tags: true, exclusionGroup: true, status: true, version: true,
    createdById: true, updatedById: true, createdAt: true, updatedAt: true,
};

const toId = (value) => (value === null || value === undefined ? null : Number(value));

export function isInstructorOnly(session) {
    return !session?.isAdmin;
}

export function bankScope({ session, organizationId }) {
    return isInstructorOnly(session) ? { organizationId, createdById: session.uid } : { organizationId };
}

export async function audit(ctx, action, entity, entityId, message, details = null) {
    await writeAdminAudit({
        organizationId: ctx.organizationId,
        actorUserId: ctx.session.uid,
        action,
        entity,
        entityId: entityId === null || entityId === undefined ? null : Number(entityId),
        message,
        details,
        request: ctx.requestInfo || null,
    });
}

export function mapBank(bank) {
    return {
        id: toId(bank.id),
        title: bank.title,
        description: bank.description ?? null,
        status: bank.status,
        ownerId: toId(bank.createdById),
        createdAt: bank.createdAt,
        updatedAt: bank.updatedAt,
    };
}

export function mapCategory(category) {
    return { id: toId(category.id), bankId: toId(category.bankId), name: category.name, sortOrder: category.sortOrder };
}

export function mapQuestion(question, usageCount = 0) {
    return {
        id: toId(question.id),
        bankId: toId(question.bankId),
        categoryId: toId(question.categoryId),
        type: question.type,
        difficulty: question.difficulty,
        stem: question.stem,
        mediaUrl: question.mediaUrl ?? null,
        options: question.options ?? null,
        answerKey: question.answerKey,
        explanation: question.explanation ?? null,
        points: Number(question.points),
        tags: Array.isArray(question.tags) ? question.tags : [],
        exclusionGroup: question.exclusionGroup ?? null,
        status: question.status,
        version: question.version,
        usageCount,
        createdAt: question.createdAt,
        updatedAt: question.updatedAt,
    };
}

async function mapQuestionWithUsage(question) {
    const usageCount = await prisma.quizAttemptQuestion.count({ where: { bankQuestionId: question.id } });
    return mapQuestion(question, usageCount);
}

export async function findBank(ctx, bankId, db = prisma) {
    const bank = await db.questionBank.findFirst({ where: { id: bankId, ...bankScope(ctx) }, select: BANK_SELECT });
    if (!bank) throw qbError('BANK_NOT_FOUND', 'ไม่พบคลังข้อสอบ');
    return bank;
}

async function findCategory(ctx, bankId, categoryId, db = prisma) {
    const category = await db.questionBankCategory.findFirst({ where: { id: categoryId, bankId, bank: bankScope(ctx) }, select: CATEGORY_SELECT });
    if (!category) throw qbError('CATEGORY_NOT_FOUND', 'ไม่พบหมวดข้อสอบ', 'categoryId');
    return category;
}

export async function findQuestion(ctx, questionId, db = prisma) {
    const question = await db.bankQuestion.findFirst({ where: { id: questionId, bank: bankScope(ctx) }, select: QUESTION_SELECT });
    if (!question) throw qbError('QUESTION_NOT_FOUND', 'ไม่พบข้อสอบ');
    return question;
}

// ---------------------------------------------------------------- banks

export async function listBanks(ctx, { status = 'active', q = '', page = 1, pageSize = 20 } = {}) {
    if (!['active', 'archived', 'all'].includes(status)) throw qbError('INVALID_STATUS', 'สถานะไม่ถูกต้อง', 'status');
    const query = String(q || '').trim();
    if (query.length > 100) throw qbError('INVALID_QUERY', 'คำค้นหาต้องไม่เกิน 100 ตัวอักษร', 'q');
    const where = { ...bankScope(ctx), ...(status === 'all' ? {} : { status }), ...(query ? { title: { contains: likeLiteral(query) } } : {}) };
    const [banks, total] = await Promise.all([prisma.questionBank.findMany({
        where,
        select: { ...BANK_SELECT, _count: { select: { categories: true, questions: { where: { status: 'active' } } } } },
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
    }), prisma.questionBank.count({ where })]);
    return { items: banks.map((bank) => ({ ...mapBank(bank), questionCount: bank._count.questions, categoryCount: bank._count.categories })), page, pageSize, total };
}

export async function createBank(ctx, body) {
    const data = validateBankInput(body);
    const bank = await prisma.questionBank.create({
        data: { title: data.title, description: data.description ?? null, organizationId: ctx.organizationId, createdById: ctx.session.uid },
        select: BANK_SELECT,
    });
    await audit(ctx, 'CREATE', 'QUESTION_BANK', bank.id, 'Created question bank');
    return mapBank(bank);
}

export async function getBank(ctx, bankId) {
    const bank = await findBank(ctx, bankId);
    const [categories, counts] = await Promise.all([
        prisma.questionBankCategory.findMany({ where: { bankId }, select: CATEGORY_SELECT, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
        prisma.bankQuestion.groupBy({ by: ['categoryId', 'difficulty'], where: { bankId, status: 'active' }, _count: { _all: true } }),
    ]);
    return {
        bank: mapBank(bank),
        categories: categories.map((category) => {
            const byDifficulty = { easy: 0, medium: 0, hard: 0 };
            for (const row of counts) if (String(row.categoryId) === String(category.id)) byDifficulty[row.difficulty] = row._count._all;
            return { ...mapCategory(category), questionCount: byDifficulty.easy + byDifficulty.medium + byDifficulty.hard, byDifficulty };
        }),
    };
}

export async function updateBank(ctx, bankId, body) {
    const before = await findBank(ctx, bankId);
    const data = validateBankInput(body, { partial: true });
    if (data.status === 'archived' && before.status !== 'archived') {
        const used = await prisma.quizDrawRule.count({ where: { bankId } });
        if (used > 0) throw qbError('BANK_IN_USE', 'คลังนี้ถูกใช้ในเงื่อนไขสุ่มข้อสอบ เก็บถาวรไม่ได้');
    }
    const bank = await prisma.questionBank.update({ where: { id: bankId }, data, select: BANK_SELECT });
    await audit(ctx, data.status === 'archived' ? 'ARCHIVE' : 'UPDATE', 'QUESTION_BANK', bankId, 'Updated question bank', { fields: Object.keys(data) });
    return mapBank(bank);
}

// ---------------------------------------------------------------- categories

export async function createCategory(ctx, bankId, body) {
    await findBank(ctx, bankId);
    const data = validateCategoryInput(body);
    try {
        const category = await prisma.questionBankCategory.create({ data: { bankId, name: data.name, sortOrder: data.sortOrder ?? 0 }, select: CATEGORY_SELECT });
        await audit(ctx, 'CREATE', 'QUESTION_BANK_CATEGORY', category.id, 'Created question bank category', { bankId });
        return mapCategory(category);
    } catch (error) {
        if (error?.code === 'P2002') throw qbError('CATEGORY_EXISTS', 'มีหมวดชื่อนี้ในคลังแล้ว', 'name');
        throw error;
    }
}

export async function updateCategory(ctx, bankId, categoryId, body) {
    await findCategory(ctx, bankId, categoryId);
    const data = validateCategoryInput(body, { partial: true });
    try {
        const category = await prisma.questionBankCategory.update({ where: { id: categoryId }, data, select: CATEGORY_SELECT });
        await audit(ctx, 'UPDATE', 'QUESTION_BANK_CATEGORY', categoryId, 'Updated question bank category', { bankId, fields: Object.keys(data) });
        return mapCategory(category);
    } catch (error) {
        if (error?.code === 'P2002') throw qbError('CATEGORY_EXISTS', 'มีหมวดชื่อนี้ในคลังแล้ว', 'name');
        throw error;
    }
}

export async function deleteCategory(ctx, bankId, categoryId) {
    await findCategory(ctx, bankId, categoryId);
    const [questions, rules] = await Promise.all([
        prisma.bankQuestion.count({ where: { categoryId } }),
        prisma.quizDrawRule.count({ where: { categoryId } }),
    ]);
    if (questions > 0 || rules > 0) throw qbError('CATEGORY_NOT_EMPTY', 'หมวดนี้ยังมีข้อสอบหรือถูกใช้ในเงื่อนไขสุ่ม ลบไม่ได้');
    await prisma.questionBankCategory.delete({ where: { id: categoryId } });
    await audit(ctx, 'DELETE', 'QUESTION_BANK_CATEGORY', categoryId, 'Deleted question bank category', { bankId });
    return { ok: true };
}

// ---------------------------------------------------------------- questions

export async function listQuestions(ctx, bankId, query) {
    await findBank(ctx, bankId);
    const where = { bankId };
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.type) {
        if (!QUESTION_TYPES.includes(query.type)) throw qbError('INVALID_TYPE', 'ประเภทคำถามไม่ถูกต้อง', 'type');
        where.type = query.type;
    }
    if (query.difficulty) {
        if (!DIFFICULTIES.includes(query.difficulty)) throw qbError('INVALID_DIFFICULTY', 'ระดับความยากไม่ถูกต้อง', 'difficulty');
        where.difficulty = query.difficulty;
    }
    const status = query.status || 'active';
    if (status !== 'all') {
        if (!STATUSES.includes(status)) throw qbError('INVALID_STATUS', 'สถานะไม่ถูกต้อง', 'status');
        where.status = status;
    }
    if (query.q) where.stem = { contains: likeLiteral(String(query.q).slice(0, 100)) };
    if (query.tag) where.tags = { array_contains: [String(query.tag).slice(0, 40)] };
    const [items, total] = await Promise.all([
        prisma.bankQuestion.findMany({
            where,
            select: { id: true, categoryId: true, type: true, difficulty: true, stem: true, points: true, tags: true, status: true, version: true, updatedAt: true },
            orderBy: { id: 'desc' },
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
        }),
        prisma.bankQuestion.count({ where }),
    ]);
    const usageRows = items.length ? await prisma.quizAttemptQuestion.groupBy({
        by: ['bankQuestionId'],
        where: { bankQuestionId: { in: items.map((item) => item.id) } },
        _count: { _all: true },
    }) : [];
    const usageByQuestionId = new Map(usageRows.map((row) => [row.bankQuestionId, row._count._all]));
    return {
        items: items.map((item) => ({
            id: toId(item.id), categoryId: toId(item.categoryId), type: item.type, difficulty: item.difficulty,
            stem: item.stem.length > 200 ? `${item.stem.slice(0, 200)}…` : item.stem, points: Number(item.points),
            tags: Array.isArray(item.tags) ? item.tags : [], status: item.status, version: item.version, usageCount: usageByQuestionId.get(item.id) ?? 0, updatedAt: item.updatedAt,
        })),
        page: query.page,
        pageSize: query.pageSize,
        total,
    };
}

async function assertCategoryInBank(bankId, categoryId, db = prisma) {
    const id = Number(categoryId);
    if (!Number.isSafeInteger(id) || id <= 0) throw qbError('INVALID_CATEGORY', 'ต้องเลือกหมวดข้อสอบ', 'categoryId');
    const category = await db.questionBankCategory.findFirst({ where: { id, bankId }, select: { id: true } });
    if (!category) throw qbError('INVALID_CATEGORY', 'หมวดนี้ไม่อยู่ในคลังข้อสอบนี้', 'categoryId');
    return id;
}

export async function createQuestion(ctx, bankId, body) {
    await findBank(ctx, bankId);
    const data = validateQuestionInput(body);
    const categoryId = await assertCategoryInBank(bankId, body.categoryId);
    const question = await prisma.bankQuestion.create({
        data: { ...data, options: dbJson(data.options), bankId, categoryId, createdById: ctx.session.uid, updatedById: ctx.session.uid },
        select: QUESTION_SELECT,
    });
    await audit(ctx, 'CREATE', 'BANK_QUESTION', question.id, 'Created bank question', { bankId, type: data.type });
    return mapQuestion(question);
}

export async function getQuestion(ctx, questionId) {
    const question = await findQuestion(ctx, questionId);
    const [mappedQuestion, rows] = await Promise.all([
        mapQuestionWithUsage(question),
        prisma.quizAttemptQuestion.findMany({
            where: { bankQuestionId: questionId, attempt: { submittedAt: { not: null } } },
            select: { isCorrect: true },
            take: 10000,
        }),
    ]);
    const correct = rows.filter((row) => row.isCorrect).length;
    return { question: mappedQuestion, stats: { attempts: rows.length, correctRate: rows.length ? Math.round((correct / rows.length) * 1000) / 1000 : null } };
}

export async function updateQuestion(ctx, questionId, body) {
    const before = await findQuestion(ctx, questionId);
    const merged = {
        type: before.type, difficulty: before.difficulty, stem: before.stem, mediaUrl: before.mediaUrl, options: before.options,
        answerKey: before.answerKey, explanation: before.explanation, points: Number(before.points), tags: before.tags,
        exclusionGroup: before.exclusionGroup, ...body,
    };
    const data = validateQuestionInput(merged);
    if (data.status === 'archived' && before.status !== 'archived') await assertNotFixed(questionId);
    const categoryId = body.categoryId !== undefined ? await assertCategoryInBank(before.bankId, body.categoryId) : before.categoryId;
    const contentChanged = isContentChange(before, data);
    const question = await prisma.bankQuestion.update({
        where: { id: questionId },
        data: { ...data, options: dbJson(data.options), categoryId, updatedById: ctx.session.uid, ...(contentChanged ? { version: { increment: 1 } } : {}) },
        select: QUESTION_SELECT,
    });
    await audit(ctx, 'UPDATE', 'BANK_QUESTION', questionId, 'Updated bank question', { fields: Object.keys(body), version: question.version });
    return mapQuestionWithUsage(question);
}

async function assertNotFixed(questionId) {
    const fixed = await prisma.quizFixedQuestion.count({ where: { bankQuestionId: questionId } });
    if (fixed > 0) throw qbError('QUESTION_IN_USE', 'ข้อนี้ถูกกำหนดเป็นข้อบังคับในแบบทดสอบ เก็บถาวรไม่ได้');
}

export async function archiveQuestion(ctx, questionId) {
    const before = await findQuestion(ctx, questionId);
    if (before.status === 'archived') return mapQuestionWithUsage(before);
    await assertNotFixed(questionId);
    const question = await prisma.bankQuestion.update({ where: { id: questionId }, data: { status: 'archived', updatedById: ctx.session.uid }, select: QUESTION_SELECT });
    await audit(ctx, 'ARCHIVE', 'BANK_QUESTION', questionId, 'Archived bank question');
    return mapQuestionWithUsage(question);
}

// ---------------------------------------------------------------- quizzes (exam builder)

async function managedQuiz(ctx, quizId) {
    const quiz = await prisma.quiz.findFirst({
        where: { id: quizId, course: { organization_id: ctx.organizationId } },
        select: {
            id: true, courseId: true, sectionId: true, title: true, passingScore: true, timeLimitMin: true, maxAttempts: true, status: true,
            shuffleQuestions: true, shuffleOptions: true, reviewMode: true,
            course: { select: { id: true, createdById: true } },
            drawRules: { select: { bankId: true, categoryId: true, difficulty: true, count: true, orderNo: true }, orderBy: { orderNo: 'asc' } },
            fixedQuestions: { select: { bankQuestionId: true, orderNo: true }, orderBy: { orderNo: 'asc' } },
            _count: { select: { quiz_attempts: true, questions: true } },
        },
    });
    if (!quiz || !canManageCourse(ctx.session, quiz.course)) throw qbError('QUIZ_NOT_FOUND', 'ไม่พบแบบทดสอบ');
    return quiz;
}

/** Validates and normalises rules + fixed ids against stock the caller may use. */
export async function validateRules(ctx, { fixedQuestionIds = [], rules = [] }, db = prisma) {
    if (!Array.isArray(fixedQuestionIds) || fixedQuestionIds.length > MAX_FIXED) throw qbError('INVALID_RULES', `ข้อบังคับต้องไม่เกิน ${MAX_FIXED} ข้อ`, 'fixedQuestionIds');
    if (!Array.isArray(rules) || rules.length > MAX_RULES) throw qbError('INVALID_RULES', `เงื่อนไขสุ่มต้องไม่เกิน ${MAX_RULES} ข้อ`, 'rules');
    const fixedIds = fixedQuestionIds.map(Number);
    if (fixedIds.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(fixedIds).size !== fixedIds.length) {
        throw qbError('INVALID_RULES', 'รหัสข้อบังคับไม่ถูกต้องหรือซ้ำ', 'fixedQuestionIds');
    }
    const fixed = fixedIds.length
        ? await db.bankQuestion.findMany({ where: { id: { in: fixedIds }, status: 'active', bank: { ...bankScope(ctx), status: 'active' } }, select: { id: true, exclusionGroup: true } })
        : [];
    if (fixed.length !== fixedIds.length) throw qbError('INVALID_RULES', 'ข้อบังคับบางข้อไม่พบหรือถูกเก็บถาวร', 'fixedQuestionIds');
    const normalised = [];
    for (const [index, rule] of rules.entries()) {
        const bankId = Number(rule?.bankId);
        const count = Number(rule?.count);
        const categoryId = rule?.categoryId === undefined || rule?.categoryId === null ? null : Number(rule.categoryId);
        const difficulty = rule?.difficulty === undefined || rule?.difficulty === null ? null : rule.difficulty;
        if (!Number.isSafeInteger(bankId) || bankId <= 0 || !Number.isInteger(count) || count < 1 || count > MAX_QUIZ_QUESTIONS
            || (categoryId !== null && (!Number.isSafeInteger(categoryId) || categoryId <= 0))
            || (difficulty !== null && !DIFFICULTIES.includes(difficulty))) {
            throw qbError('INVALID_RULES', `เงื่อนไขสุ่มข้อที่ ${index + 1} ไม่ถูกต้อง`, `rules.${index}`);
        }
        const bank = await db.questionBank.findFirst({ where: { id: bankId, ...bankScope(ctx), status: 'active' }, select: { id: true } });
        if (!bank) throw qbError('INVALID_RULES', `ไม่พบคลังข้อสอบของเงื่อนไขข้อที่ ${index + 1}`, `rules.${index}.bankId`);
        if (categoryId !== null) {
            const category = await db.questionBankCategory.findFirst({ where: { id: categoryId, bankId }, select: { id: true } });
            if (!category) throw qbError('INVALID_RULES', `หมวดของเงื่อนไขข้อที่ ${index + 1} ไม่อยู่ในคลังนี้`, `rules.${index}.categoryId`);
        }
        normalised.push({ bankId, categoryId, difficulty, count, orderNo: index + 1 });
    }
    const total = fixedIds.length + normalised.reduce((sum, rule) => sum + rule.count, 0);
    if (total > MAX_QUIZ_QUESTIONS) throw qbError('INVALID_RULES', `แบบทดสอบมีได้ไม่เกิน ${MAX_QUIZ_QUESTIONS} ข้อ`, 'rules');

    // Stock check. Each rule needs enough active questions in its own pool,
    // and all rules of one bank together cannot ask for more than the bank
    // holds. Overlapping pools are a necessary-condition check only; the draw
    // itself is exact and refuses with INSUFFICIENT_QUESTIONS.
    // A draw takes at most one question per exclusion group, and a group a
    // fixed question already uses is closed (QA round 2 F18), so stock is
    // ungrouped questions + distinct open groups.
    const availability = [];
    const notFixed = { id: { notIn: fixedIds.length ? fixedIds : [0] } };
    const closedGroups = new Set(fixed.map((question) => question.exclusionGroup).filter(Boolean));
    const drawable = async (where) => {
        const rows = await db.bankQuestion.findMany({ where, select: { exclusionGroup: true } });
        const groups = new Set();
        let ungrouped = 0;
        for (const row of rows) {
            if (!row.exclusionGroup) ungrouped += 1;
            else if (!closedGroups.has(row.exclusionGroup)) groups.add(row.exclusionGroup);
        }
        return ungrouped + groups.size;
    };
    for (const [index, rule] of normalised.entries()) {
        const available = await drawable({ bankId: rule.bankId, status: 'active', ...notFixed, ...(rule.categoryId ? { categoryId: rule.categoryId } : {}), ...(rule.difficulty ? { difficulty: rule.difficulty } : {}) });
        availability.push(available);
        if (available < rule.count) {
            throw qbError('INSUFFICIENT_QUESTIONS', `เงื่อนไขสุ่มข้อที่ ${index + 1} มีข้อสอบพร้อมใช้ ${available} ข้อ แต่ต้องการ ${rule.count} ข้อ`, `rules.${index}.count`, 400);
        }
    }
    for (const bankId of new Set(normalised.map((rule) => rule.bankId))) {
        const demand = normalised.filter((rule) => rule.bankId === bankId).reduce((sum, rule) => sum + rule.count, 0);
        const stock = await drawable({ bankId, status: 'active', ...notFixed });
        if (demand > stock) throw qbError('INSUFFICIENT_QUESTIONS', `คลังข้อสอบมีข้อพร้อมใช้ ${stock} ข้อ แต่เงื่อนไขรวมต้องการ ${demand} ข้อ`, 'rules', 400);
    }
    return { fixedIds, rules: normalised, availability };
}

function quizSettings(body, existing = {}) {
    const out = {};
    for (const key of ['shuffleQuestions', 'shuffleOptions']) {
        if (body[key] !== undefined) {
            if (typeof body[key] !== 'boolean') throw qbError('INVALID_RULES', `${key} ต้องเป็น true หรือ false`, key);
            out[key] = body[key];
        }
    }
    if (body.reviewMode !== undefined) {
        if (!REVIEW_MODES.includes(body.reviewMode)) throw qbError('INVALID_RULES', 'reviewMode ต้องเป็น none, score หรือ answers', 'reviewMode');
        out.reviewMode = body.reviewMode;
    }
    return { ...existing, ...out };
}

export function mapQuiz(quiz, availability = null) {
    const ruleCount = (quiz.drawRules || []).reduce((sum, rule) => sum + rule.count, 0);
    return {
        id: toId(quiz.id),
        courseId: toId(quiz.courseId),
        title: quiz.title,
        passingScore: Number(quiz.passingScore),
        timeLimitMin: quiz.timeLimitMin ?? null,
        maxAttempts: quiz.maxAttempts ?? null,
        status: quiz.status,
        shuffleQuestions: quiz.shuffleQuestions,
        shuffleOptions: quiz.shuffleOptions,
        reviewMode: quiz.reviewMode,
        fixedQuestionIds: (quiz.fixedQuestions || []).map((row) => toId(row.bankQuestionId)),
        rules: (quiz.drawRules || []).map((rule, index) => ({
            bankId: toId(rule.bankId), categoryId: toId(rule.categoryId), difficulty: rule.difficulty ?? null, count: rule.count,
            ...(availability ? { available: availability[index] ?? null } : {}),
        })),
        questionCount: (quiz.fixedQuestions || []).length + ruleCount,
        locked: Number(quiz._count?.quiz_attempts || 0) > 0,
    };
}

export async function createQuiz(ctx, body) {
    const courseId = Number(body.courseId);
    if (!Number.isSafeInteger(courseId) || courseId <= 0) throw qbError('INVALID_ID', 'ต้องระบุหลักสูตร', 'courseId');
    const course = await prisma.course.findFirst({ where: { id: courseId, organization_id: ctx.organizationId }, select: { id: true, createdById: true } });
    if (!course) throw qbError('COURSE_NOT_FOUND', 'ไม่พบหลักสูตร', 'courseId');
    if (!canManageCourse(ctx.session, course)) throw qbError('COURSE_FORBIDDEN', 'คุณจัดการได้เฉพาะหลักสูตรที่คุณสร้าง', 'courseId');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 255) throw qbError('INVALID_TITLE', 'ชื่อแบบทดสอบต้องมี 1–255 ตัวอักษร', 'title');
    const passingScore = Number(body.passingScore);
    if (typeof body.passingScore !== 'number' || !Number.isFinite(passingScore) || passingScore < 0 || passingScore > 100) throw qbError('INVALID_PASS_MARK', 'คะแนนผ่านต้องอยู่ระหว่าง 0–100', 'passingScore');
    const optionalInt = (value, field, max, code, message) => {
        if (value === undefined || value === null) return null;
        if (!Number.isInteger(value) || value < 1 || value > max) throw qbError(code, message, field);
        return value;
    };
    const timeLimitMin = optionalInt(body.timeLimitMin, 'timeLimitMin', 1440, 'INVALID_TIME_LIMIT', 'เวลาทำข้อสอบต้องอยู่ระหว่าง 1–1440 นาที');
    const maxAttempts = optionalInt(body.maxAttempts, 'maxAttempts', 100, 'INVALID_ATTEMPTS', 'จำนวนครั้งต้องอยู่ระหว่าง 1–100');
    const status = body.status ?? 'draft';
    if (!['draft', 'published'].includes(status)) throw qbError('INVALID_STATUS', 'สถานะต้องเป็น draft หรือ published', 'status');
    const section = await prisma.section.findFirst({ where: { courseId }, orderBy: [{ orderNo: 'asc' }, { id: 'asc' }], select: { id: true } });
    // No section yet (4b item 4): the quiz gets its own assessment section,
    // created in the same transaction (not public; type "quiz").
    const settings = quizSettings(body, { shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score' });
    const { fixedIds, rules } = await validateRules(ctx, body);
    const quiz = await prisma.$transaction(async (tx) => {
        const sectionId = section?.id ?? (await tx.section.create({
            data: { courseId, title: 'แบบทดสอบ', orderNo: 1, sectionType: 'quiz', isActive: true, isPublic: false },
            select: { id: true },
        })).id;
        const created = await tx.quiz.create({
            data: { courseId, sectionId, title, passingScore, timeLimitMin, maxAttempts, status, ...settings },
            select: { id: true },
        });
        if (fixedIds.length) await tx.quizFixedQuestion.createMany({ data: fixedIds.map((id, index) => ({ quizId: created.id, bankQuestionId: id, orderNo: index + 1 })) });
        if (rules.length) await tx.quizDrawRule.createMany({ data: rules.map((rule) => ({ ...rule, quizId: created.id })) });
        return created;
    });
    await audit(ctx, 'CREATE', 'QUIZ', quiz.id, 'Created bank-backed quiz', { courseId, rules: rules.length, fixed: fixedIds.length });
    return mapQuiz(await managedQuiz(ctx, Number(quiz.id)));
}

export async function getQuiz(ctx, quizId) {
    const quiz = await managedQuiz(ctx, quizId);
    const availability = [];
    for (const rule of quiz.drawRules) {
        availability.push(await prisma.bankQuestion.count({ where: { bankId: rule.bankId, status: 'active', ...(rule.categoryId ? { categoryId: rule.categoryId } : {}), ...(rule.difficulty ? { difficulty: rule.difficulty } : {}) } }));
    }
    const fixed = quiz.fixedQuestions.length ? await prisma.bankQuestion.findMany({
        where: { id: { in: quiz.fixedQuestions.map((row) => row.bankQuestionId) } },
        select: { id: true, stem: true, type: true, difficulty: true },
    }) : [];
    const fixedById = new Map(fixed.map((question) => [String(question.id), question]));
    return { ...mapQuiz(quiz, availability), fixedQuestions: quiz.fixedQuestions.map((row) => {
        const question = fixedById.get(String(row.bankQuestionId));
        return question ? { id: toId(question.id), stem: question.stem, type: question.type, difficulty: question.difficulty } : null;
    }).filter(Boolean) };
}

function quizPatch(body) {
    const unknown = Object.keys(body || {}).filter((key) => !['title', 'passingScore', 'timeLimitMin', 'maxAttempts', 'status'].includes(key));
    if (unknown.length) throw qbError('UNKNOWN_FIELD', 'ส่งข้อมูลที่ไม่รองรับมาด้วย', unknown[0]);
    const data = {};
    if (body.title !== undefined) {
        if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 255) throw qbError('INVALID_TITLE', 'ชื่อแบบทดสอบต้องมี 1–255 ตัวอักษร', 'title');
        data.title = body.title.trim();
    }
    if (body.passingScore !== undefined) {
        if (typeof body.passingScore !== 'number' || !Number.isFinite(body.passingScore) || body.passingScore < 0 || body.passingScore > 100) throw qbError('INVALID_PASS_MARK', 'คะแนนผ่านต้องอยู่ระหว่าง 0–100', 'passingScore');
        data.passingScore = body.passingScore;
    }
    for (const [field, max, code, message] of [['timeLimitMin', 1440, 'INVALID_TIME_LIMIT', 'เวลาทำข้อสอบต้องอยู่ระหว่าง 1–1440 นาที'], ['maxAttempts', 100, 'INVALID_ATTEMPTS', 'จำนวนครั้งต้องอยู่ระหว่าง 1–100']]) {
        if (body[field] === undefined) continue;
        if (body[field] !== null && (!Number.isInteger(body[field]) || body[field] < 1 || body[field] > max)) throw qbError(code, message, field);
        data[field] = body[field];
    }
    if (body.status !== undefined) {
        if (!['draft', 'published', 'archived'].includes(body.status)) throw qbError('INVALID_STATUS', 'สถานะต้องเป็น draft, published หรือ archived', 'status');
        data.status = body.status;
    }
    if (!Object.keys(data).length) throw qbError('EMPTY_UPDATE', 'ไม่มีข้อมูลสำหรับแก้ไข');
    return data;
}

export async function updateQuiz(ctx, quizId, body) {
    const quiz = await managedQuiz(ctx, quizId);
    const data = quizPatch(body);
    const updated = await prisma.quiz.update({ where: { id: quiz.id }, data, select: { id: true } });
    await audit(ctx, 'UPDATE', 'QUIZ', quizId, 'Updated quiz settings', { fields: Object.keys(data), attempts: Number(quiz._count.quiz_attempts) });
    return getQuiz(ctx, Number(updated.id));
}

export async function archiveQuiz(ctx, quizId) {
    const quiz = await managedQuiz(ctx, quizId);
    if (Number(quiz._count.quiz_attempts) > 0) throw qbError('QUIZ_IN_USE', 'แบบทดสอบนี้มีผู้เข้าสอบแล้ว เก็บถาวรไม่ได้');
    const updated = await prisma.quiz.update({ where: { id: quiz.id }, data: { status: 'archived' }, select: { id: true } });
    await audit(ctx, 'ARCHIVE', 'QUIZ', quizId, 'Archived quiz');
    return getQuiz(ctx, Number(updated.id));
}

export async function setQuizRules(ctx, quizId, body) {
    const quiz = await managedQuiz(ctx, quizId);
    if (Number(quiz._count.quiz_attempts) > 0) throw qbError('QUIZ_RULES_LOCKED', 'แบบทดสอบนี้มีผู้เข้าสอบแล้ว แก้เงื่อนไขสุ่มไม่ได้');
    const settings = quizSettings(body);
    const { fixedIds, rules } = await validateRules(ctx, { fixedQuestionIds: body.fixedQuestionIds ?? [], rules: body.rules ?? [] });
    await prisma.$transaction(async (tx) => {
        await tx.quizFixedQuestion.deleteMany({ where: { quizId } });
        await tx.quizDrawRule.deleteMany({ where: { quizId } });
        if (fixedIds.length) await tx.quizFixedQuestion.createMany({ data: fixedIds.map((id, index) => ({ quizId, bankQuestionId: id, orderNo: index + 1 })) });
        if (rules.length) await tx.quizDrawRule.createMany({ data: rules.map((rule) => ({ ...rule, quizId })) });
        if (Object.keys(settings).length) await tx.quiz.update({ where: { id: quizId }, data: settings });
    });
    await audit(ctx, 'UPDATE', 'QUIZ', quizId, 'Updated quiz draw rules', { rules: rules.length, fixed: fixedIds.length });
    return getQuiz(ctx, quizId);
}

// ---------------------------------------------------------------- item analysis

async function analysisFor(where) {
    const attempts = await prisma.quizAttempt.findMany({
        where: { submittedAt: { not: null }, questions: { some: {} }, ...where },
        select: {
            score: true,
            questions: { select: { bankQuestionId: true, legacyQuestionId: true, stem: true, type: true, isCorrect: true, bankQuestion: { select: { difficulty: true, bankId: true } } } },
        },
        orderBy: { id: 'desc' },
        take: 5000,
    });
    return itemAnalysis(attempts.map((attempt) => ({
        score: Number(attempt.score ?? 0),
        questions: attempt.questions.map((row) => ({
            key: row.bankQuestionId ? `b${row.bankQuestionId}` : `l${row.legacyQuestionId ?? row.stem}`,
            isCorrect: Boolean(row.isCorrect),
            meta: {
                bankQuestionId: toId(row.bankQuestionId),
                stem: row.stem.length > 200 ? `${row.stem.slice(0, 200)}…` : row.stem,
                type: row.type,
                difficulty: row.bankQuestion?.difficulty ?? null,
                bankId: toId(row.bankQuestion?.bankId),
            },
        })),
    })));
}

export async function quizAnalysis(ctx, quizId) {
    await managedQuiz(ctx, quizId);
    const result = await analysisFor({ quizId });
    if (!isInstructorOnly(ctx.session)) return result;
    // An instructor may run another instructor's bank inside their quiz; the
    // stats stay, but that bank's question text and ids do not (QA round 2 F25).
    const own = new Set((await prisma.questionBank.findMany({ where: bankScope(ctx), select: { id: true } })).map((bank) => toId(bank.id)));
    return {
        ...result,
        items: result.items.map((item) => (item.bankId === null || own.has(item.bankId)
            ? item
            : { ...item, bankQuestionId: null, bankId: null, stem: null, redacted: true })),
    };
}

export async function bankAnalysis(ctx, bankId) {
    await findBank(ctx, bankId);
    const result = await analysisFor({ questions: { some: { bankQuestion: { bankId } } } });
    return { ...result, items: result.items.filter((item) => item.bankId === bankId) };
}

// ---------------------------------------------------------------- exam sets

/**
 * Bank-backed quizzes the caller may bind as a pre/post-test or EXAM round
 * exam set (4b item 4): admins see the organization's, instructors only those
 * in courses they created.
 */
export async function listExamSets(ctx, { page = 1, pageSize = 20 } = {}) {
    const quizzes = await prisma.quiz.findMany({
        where: {
            course: { organization_id: ctx.organizationId, ...(isInstructorOnly(ctx.session) ? { createdById: ctx.session.uid } : {}) },
        },
        select: {
            id: true, title: true, status: true, courseId: true, passingScore: true,
            course: { select: { title: true } },
            drawRules: { select: { count: true } },
            _count: { select: { fixedQuestions: true } },
        },
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
    });
    const total = await prisma.quiz.count({ where: { course: { organization_id: ctx.organizationId, ...(isInstructorOnly(ctx.session) ? { createdById: ctx.session.uid } : {}) } } });
    return { items: quizzes.map((quiz) => ({
        id: toId(quiz.id),
        title: quiz.title,
        status: quiz.status,
        courseId: toId(quiz.courseId),
        courseTitle: quiz.course?.title || '',
        passingScore: Number(quiz.passingScore),
        questionCount: quiz._count.fixedQuestions + quiz.drawRules.reduce((sum, rule) => sum + Number(rule.count || 0), 0),
    })), page, pageSize, total };
}

/** @jest-environment node */

jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/prisma', () => {
    const model = () => ({
        findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), createMany: jest.fn(), update: jest.fn(),
        updateMany: jest.fn(), delete: jest.fn(), deleteMany: jest.fn(), count: jest.fn(), groupBy: jest.fn(),
    });
    const db = {
        questionBank: model(), questionBankCategory: model(), bankQuestion: model(), quizDrawRule: model(), quizFixedQuestion: model(),
        quizAttemptQuestion: model(), quizAttempt: model(), quiz: model(), course: model(), section: model(),
    };
    db.$transaction = jest.fn(async (work) => (typeof work === 'function' ? work(db) : Promise.all(work)));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({
    requireSession: jest.fn(async (_request, options = {}) => {
        const session = globalThis.__qbSession;
        const { NextResponse } = await import('next/server');
        if (!session) return { session: null, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
        const instructor = session.role === 'instructor';
        if (options.requireAdmin && !session.isAdmin && !(options.allowInstructor && instructor)) {
            return { session: null, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
        }
        return { session, response: null };
    }),
}));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import * as banksRoute from './banks/route';
import * as bankRoute from './banks/[bankId]/route';
import * as categoriesRoute from './banks/[bankId]/categories/route';
import * as categoryRoute from './banks/[bankId]/categories/[categoryId]/route';
import * as questionsRoute from './banks/[bankId]/questions/route';
import * as questionRoute from './questions/[questionId]/route';
import * as importRoute from './banks/[bankId]/import/route';
import * as exportRoute from './banks/[bankId]/export/route';
import * as quizzesRoute from './quizzes/route';
import * as quizRoute from './quizzes/[quizId]/route';
import * as rulesRoute from './quizzes/[quizId]/rules/route';
import * as analysisRoute from './quizzes/[quizId]/analysis/route';
import * as examSetsRoute from './exam-sets/route';

const ADMIN = { uid: 1, role: 'admin', isAdmin: true };
const INSTRUCTOR = { uid: 20, role: 'instructor', isAdmin: false };
const LEARNER = { uid: 7, role: 'learner', isAdmin: false };
const THAI = /[฀-๿]/;
const BANK = { id: 5n, title: 'คลัง', description: null, status: 'active', createdById: 20n, createdAt: new Date(), updatedAt: new Date() };
const QUESTION = {
    id: 9n, bankId: 5n, categoryId: 3n, type: 'single_choice', difficulty: 'easy', stem: 'ข้อใดถูก', mediaUrl: null,
    options: [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }], answerKey: { correct: ['a'] }, explanation: null, points: '1.00', tags: [],
    exclusionGroup: null, status: 'active', version: 1, usageCount: 0, createdById: 20n, updatedById: null, createdAt: new Date(), updatedAt: new Date(),
};

const req = (method, body, { url = 'http://localhost/api/admin/question-bank/x', headers = {} } = {}) => new Request(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const params = (values) => ({ params: Promise.resolve(values) });
const as = (session) => { globalThis.__qbSession = session; };

beforeEach(() => {
    jest.clearAllMocks();
    takeRateLimitToken.mockReturnValue({ allowed: true });
    as(ADMIN);
    prisma.questionBank.findFirst.mockResolvedValue(BANK);
    prisma.bankQuestion.findFirst.mockResolvedValue(QUESTION);
});

describe('access matrix', () => {
    test('anonymous 401 and learner 403 on every admin route', async () => {
        for (const session of [null, LEARNER]) {
            as(session);
            const expected = session ? 403 : 401;
            expect((await banksRoute.GET(req('GET'))).status).toBe(expected);
            expect((await banksRoute.POST(req('POST', { title: 'x' }))).status).toBe(expected);
            expect((await questionRoute.PATCH(req('PATCH', { stem: 'x' }), params({ questionId: '9' }))).status).toBe(expected);
            expect((await rulesRoute.PUT(req('PUT', { rules: [] }), params({ quizId: '4' }))).status).toBe(expected);
        }
        expect(prisma.questionBank.findMany).not.toHaveBeenCalled();
        expect(writeAdminAudit).not.toHaveBeenCalled();
    });

    test('instructors are scoped to their own banks; admins see the organisation', async () => {
        prisma.questionBank.findMany.mockResolvedValue([]);
        as(INSTRUCTOR);
        await banksRoute.GET(req('GET'));
        expect(prisma.questionBank.findMany.mock.calls[0][0].where).toEqual({ organizationId: 1, createdById: 20, status: 'active' });
        as(ADMIN);
        await banksRoute.GET(req('GET'));
        expect(prisma.questionBank.findMany.mock.calls[1][0].where).toEqual({ organizationId: 1, status: 'active' });
    });

    test("another instructor's bank or question is a 404, never a 403", async () => {
        as({ uid: 21, role: 'instructor', isAdmin: false });
        prisma.questionBank.findFirst.mockResolvedValue(null);
        prisma.bankQuestion.findFirst.mockResolvedValue(null);
        const bank = await bankRoute.GET(req('GET'), params({ bankId: '5' }));
        expect(bank.status).toBe(404);
        expect((await bank.json()).error.code).toBe('BANK_NOT_FOUND');
        expect(prisma.questionBank.findFirst.mock.calls[0][0].where).toEqual({ id: 5, organizationId: 1, createdById: 21 });
        const question = await questionRoute.GET(req('GET'), params({ questionId: '9' }));
        expect(question.status).toBe(404);
        expect(prisma.bankQuestion.findFirst.mock.calls[0][0].where).toEqual({ id: 9, bank: { organizationId: 1, createdById: 21 } });
    });

    test('bad ids are 400 INVALID_ID before any query', async () => {
        for (const id of ['abc', '0', '-1', '1e5']) {
            const response = await bankRoute.GET(req('GET'), params({ bankId: id }));
            expect(response.status).toBe(400);
            expect((await response.json()).error.code).toBe('INVALID_ID');
        }
        expect(prisma.questionBank.findFirst).not.toHaveBeenCalled();
    });

    test('writes are rate limited per user', async () => {
        takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
        const response = await banksRoute.POST(req('POST', { title: 'x' }));
        expect(response.status).toBe(429);
        expect(response.headers.get('Retry-After')).toBe('60');
    });
});

describe('banks, categories and questions', () => {
    test('create bank: validation and audit', async () => {
        const bad = await banksRoute.POST(req('POST', { title: '' }));
        expect(bad.status).toBe(400);
        expect((await bad.json()).error).toEqual({ code: 'INVALID_TITLE', message: expect.stringMatching(THAI), field: 'title' });
        prisma.questionBank.create.mockResolvedValue(BANK);
        const ok = await banksRoute.POST(req('POST', { title: 'คลัง Excel' }));
        expect(ok.status).toBe(201);
        expect(prisma.questionBank.create.mock.calls[0][0].data).toEqual({ title: 'คลัง Excel', description: null, organizationId: 1, createdById: 1 });
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'QUESTION_BANK', actorUserId: 1 }));
    });

    test('archiving a bank used by a draw rule is refused', async () => {
        prisma.quizDrawRule.count.mockResolvedValue(2);
        const response = await bankRoute.DELETE(req('DELETE'), params({ bankId: '5' }));
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('BANK_IN_USE');
        expect(prisma.questionBank.update).not.toHaveBeenCalled();
    });

    test('duplicate category name → 409; non-empty category cannot be deleted', async () => {
        prisma.questionBankCategory.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
        expect((await (await categoriesRoute.POST(req('POST', { name: 'Excel' }), params({ bankId: '5' }))).json()).error.code).toBe('CATEGORY_EXISTS');
        prisma.questionBankCategory.findFirst.mockResolvedValue({ id: 3n, bankId: 5n, name: 'Excel', sortOrder: 0 });
        prisma.bankQuestion.count.mockResolvedValue(4);
        prisma.quizDrawRule.count.mockResolvedValue(0);
        const response = await categoryRoute.DELETE(req('DELETE'), params({ bankId: '5', categoryId: '3' }));
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('CATEGORY_NOT_EMPTY');
        expect(prisma.questionBankCategory.delete).not.toHaveBeenCalled();
    });

    test('create question validates the payload and the category belongs to the bank', async () => {
        const invalid = await questionsRoute.POST(req('POST', { categoryId: 3, type: 'single_choice', stem: 'x', options: [{ id: 'a', text: 'x' }], answerKey: { correct: ['a'] } }), params({ bankId: '5' }));
        expect((await invalid.json()).error.code).toBe('INVALID_OPTIONS');
        prisma.questionBankCategory.findFirst.mockResolvedValue(null);
        const foreign = await questionsRoute.POST(req('POST', { categoryId: 99, type: 'true_false', stem: 'x', answerKey: { correct: ['true'] } }), params({ bankId: '5' }));
        expect((await foreign.json()).error).toEqual(expect.objectContaining({ code: 'INVALID_CATEGORY', field: 'categoryId' }));
        prisma.questionBankCategory.findFirst.mockResolvedValue({ id: 3n });
        prisma.bankQuestion.create.mockResolvedValue({ ...QUESTION, type: 'true_false', options: null, answerKey: { correct: ['true'] } });
        const ok = await questionsRoute.POST(req('POST', { categoryId: 3, type: 'true_false', stem: 'จริงไหม', answerKey: { correct: ['true'] } }), params({ bankId: '5' }));
        expect(ok.status).toBe(201);
        expect(prisma.bankQuestion.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ options: 'DbNull', bankId: 5, categoryId: 3, createdById: 1 }));
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'BANK_QUESTION' }));
    });

    test('list never returns answer keys', async () => {
        prisma.bankQuestion.findMany.mockResolvedValue([{ id: 9n, categoryId: 3n, type: 'single_choice', difficulty: 'easy', stem: 's', points: '1', tags: [], status: 'active', version: 1, updatedAt: new Date() }]);
        prisma.bankQuestion.count.mockResolvedValue(1);
        prisma.quizAttemptQuestion.groupBy.mockResolvedValue([{ bankQuestionId: 9n, _count: { _all: 3 } }]);
        const response = await questionsRoute.GET(req('GET', undefined, { url: 'http://localhost/api/admin/question-bank/banks/5/questions?page=1&pageSize=10' }), params({ bankId: '5' }));
        expect(response.status).toBe(200);
        expect(Object.keys(prisma.bankQuestion.findMany.mock.calls[0][0].select)).not.toContain('answerKey');
        const { items } = await response.json();
        expect(items[0]).toMatchObject({ id: 9, usageCount: 3 });
        expect(items[0]).not.toHaveProperty('answerKey');
    });

    test('editing content bumps the version; tags only does not', async () => {
        prisma.quizAttemptQuestion.count.mockResolvedValue(0);
        prisma.bankQuestion.update.mockImplementation(async ({ data }) => ({ ...QUESTION, ...data, version: data.version ? 2 : 1 }));
        const contentEdit = await questionRoute.PATCH(req('PATCH', { stem: 'โจทย์ใหม่' }), params({ questionId: '9' }));
        expect(contentEdit.status).toBe(200);
        expect(prisma.bankQuestion.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });
        const tagsEdit = await questionRoute.PATCH(req('PATCH', { tags: ['excel'] }), params({ questionId: '9' }));
        expect(tagsEdit.status).toBe(200);
        expect(prisma.bankQuestion.update.mock.calls[1][0].data.version).toBeUndefined();
        expect(writeAdminAudit).toHaveBeenCalledTimes(2);
    });

    test('a fixed question cannot be archived', async () => {
        prisma.quizFixedQuestion.count.mockResolvedValue(1);
        const response = await questionRoute.DELETE(req('DELETE'), params({ questionId: '9' }));
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('QUESTION_IN_USE');
    });
});

describe('import and export', () => {
    const csvRequest = (text, query = '') => {
        const form = new FormData();
        form.append('file', new File([text], 'questions.csv', { type: 'text/csv' }));
        return new Request(`http://localhost/api/admin/question-bank/banks/5/import${query}`, { method: 'POST', body: form });
    };
    const goodCsv = 'category,type,stem,answer\r\nใหม่,true_false,ข้อหนึ่ง,ถูก\r\nExcel,fill_blank,ข้อสอง,a|b\r\n';

    beforeEach(() => {
        prisma.questionBankCategory.findMany.mockResolvedValue([{ id: 3n, name: 'Excel' }]);
        prisma.questionBankCategory.create.mockResolvedValue({ id: 4n });
    });

    test('dry run reports without writing', async () => {
        const response = await importRoute.POST(csvRequest(goodCsv, '?dryRun=1'), params({ bankId: '5' }));
        const body = await response.json();
        expect(response.status).toBe(200);
        expect(body).toEqual(expect.objectContaining({ dryRun: true, totals: { rows: 2, valid: 2, errors: 0, newCategories: 1 }, newCategories: ['ใหม่'] }));
        expect(JSON.stringify(body)).not.toMatch(/answerKey/);
        expect(prisma.bankQuestion.createMany).not.toHaveBeenCalled();
        expect(writeAdminAudit).not.toHaveBeenCalled();
    });

    test('commit with any row error writes nothing and returns the report (422)', async () => {
        const response = await importRoute.POST(csvRequest(`${goodCsv}Excel,single_choice,ข้อสาม,Z\r\n`), params({ bankId: '5' }));
        expect(response.status).toBe(422);
        const body = await response.json();
        expect(body.error.code).toBe('IMPORT_HAS_ERRORS');
        expect(body.rows[2]).toEqual(expect.objectContaining({ line: 4, status: 'ERROR' }));
        expect(prisma.bankQuestion.createMany).not.toHaveBeenCalled();
    });

    test('commit creates new categories and all rows in one transaction, audited', async () => {
        const response = await importRoute.POST(csvRequest(goodCsv), params({ bankId: '5' }));
        expect(await response.json()).toEqual({ dryRun: false, imported: 2, newCategories: ['ใหม่'] });
        const rows = prisma.bankQuestion.createMany.mock.calls[0][0].data;
        expect(rows.map((row) => [row.categoryId, row.type])).toEqual([[4n, 'true_false'], [3n, 'fill_blank']]);
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'IMPORT', entity: 'BANK_QUESTION' }));
    });

    test.each([
        [new File(['x'], 'q.txt'), 'INVALID_FILE'],
        // UTF-16 is an encoding problem (QA round 2 F19, shared CSV decoder).
        [new File([new Uint8Array([0xff, 0xfe, 0x00])], 'q.csv'), 'INVALID_ENCODING'],
        [new File([new Uint8Array([0xc3, 0x28])], 'q.csv'), 'INVALID_ENCODING'],
    ])('bad files are refused (%#)', async (file, code) => {
        const form = new FormData();
        form.append('file', file);
        const response = await importRoute.POST(new Request('http://localhost/x', { method: 'POST', body: form }), params({ bankId: '5' }));
        expect((await response.json()).error.code).toBe(code);
    });

    test('export is import-compatible CSV and audited', async () => {
        prisma.bankQuestion.findMany.mockResolvedValue([{ ...QUESTION, category: { name: 'Excel' } }]);
        const response = await exportRoute.GET(req('GET'), params({ bankId: '5' }));
        expect(response.headers.get('content-type')).toMatch(/text\/csv/);
        const text = await response.text();
        // Response.text() drops the UTF-8 BOM the file carries for Excel.
        expect(text).toMatch(/^﻿?category,type,difficulty,stem/);
        expect(text).toContain('Excel,single_choice,easy,ข้อใดถูก,x,y');
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'EXPORT' }));
    });
});

describe('exam builder rules', () => {
    const quizRow = (attempts = 0) => ({
        id: 4n, courseId: 50n, sectionId: 1n, title: 'สอบ', passingScore: '60', timeLimitMin: 30, maxAttempts: 2, status: 'published',
        shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score', course: { id: 50n, createdById: 20n }, drawRules: [], fixedQuestions: [],
        _count: { quiz_attempts: attempts, questions: 0 },
    });

    test('rules are locked after the first attempt', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(1));
        const response = await rulesRoute.PUT(req('PUT', { rules: [] }), params({ quizId: '4' }));
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('QUIZ_RULES_LOCKED');
    });

    test('a rule asking for more than the pool holds is refused with the rule field', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0));
        prisma.questionBank.findFirst.mockResolvedValue({ id: 5n });
        prisma.bankQuestion.findMany.mockResolvedValue([{ exclusionGroup: null }, { exclusionGroup: null }, { exclusionGroup: null }]);
        const response = await rulesRoute.PUT(req('PUT', { rules: [{ bankId: 5, count: 4 }] }), params({ quizId: '4' }));
        expect(response.status).toBe(400);
        expect((await response.json()).error).toEqual(expect.objectContaining({ code: 'INSUFFICIENT_QUESTIONS', field: 'rules.0.count' }));
    });

    test('QA round 2 F18: exclusion groups count once in stock, and a fixed question closes its group', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0));
        prisma.questionBank.findFirst.mockResolvedValue({ id: 5n });
        // 5 rows but only 3 drawable: 1 ungrouped + groups g1 and g2.
        const pool = [{ exclusionGroup: null }, { exclusionGroup: 'g1' }, { exclusionGroup: 'g1' }, { exclusionGroup: 'g2' }, { exclusionGroup: 'g2' }];
        prisma.bankQuestion.findMany.mockResolvedValue(pool);
        const tooMany = await rulesRoute.PUT(req('PUT', { rules: [{ bankId: 5, count: 4 }] }), params({ quizId: '4' }));
        expect(tooMany.status).toBe(400);
        expect((await tooMany.json()).error).toEqual(expect.objectContaining({ code: 'INSUFFICIENT_QUESTIONS', field: 'rules.0.count' }));

        prisma.bankQuestion.findMany.mockReset();
        prisma.bankQuestion.findMany.mockResolvedValueOnce([{ id: 9n, exclusionGroup: 'g1' }]).mockResolvedValue(pool);
        const closed = await rulesRoute.PUT(req('PUT', { fixedQuestionIds: [9], rules: [{ bankId: 5, count: 3 }] }), params({ quizId: '4' }));
        expect(closed.status).toBe(400);
        expect((await closed.json()).error.code).toBe('INSUFFICIENT_QUESTIONS');
    });

    test("QA round 2 F25: an instructor's quiz analysis redacts items from banks they do not own", async () => {
        as(INSTRUCTOR);
        prisma.quiz.findFirst.mockResolvedValue(quizRow(1));
        prisma.questionBank.findMany.mockResolvedValue([{ id: 5n }]);
        const row = (bankQuestionId, bankId, stem) => ({ bankQuestionId, legacyQuestionId: null, stem, type: 'single_choice', isCorrect: true, bankQuestion: { difficulty: 'easy', bankId } });
        prisma.quizAttempt.findMany.mockResolvedValue([{ score: 100, questions: [row(9n, 5n, 'ของฉัน'), row(77n, 6n, 'ข้อสอบลับของคนอื่น'), { bankQuestionId: null, legacyQuestionId: 3n, stem: 'ข้อเดิม', type: 'single_choice', isCorrect: false, bankQuestion: null }] }]);
        const response = await analysisRoute.GET(req('GET'), params({ quizId: '4' }));
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(JSON.stringify(body)).not.toContain('ข้อสอบลับของคนอื่น');
        expect(JSON.stringify(body)).not.toContain('"bankQuestionId":77');
        expect(body.items.find((item) => item.redacted)).toEqual(expect.objectContaining({ stem: null, bankId: null, bankQuestionId: null, responses: 1 }));
        expect(body.items.map((item) => item.stem)).toEqual(expect.arrayContaining(['ของฉัน', 'ข้อเดิม']));
        expect(prisma.questionBank.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ createdById: 20 }) }));

        as(ADMIN);
        const adminBody = await (await analysisRoute.GET(req('GET'), params({ quizId: '4' }))).json();
        expect(JSON.stringify(adminBody)).toContain('ข้อสอบลับของคนอื่น');
    });

    test("an instructor cannot draw from another instructor's bank or edit another's course quiz", async () => {
        as(INSTRUCTOR);
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0));
        prisma.questionBank.findFirst.mockResolvedValue(null);
        const foreign = await rulesRoute.PUT(req('PUT', { rules: [{ bankId: 77, count: 1 }] }), params({ quizId: '4' }));
        expect((await foreign.json()).error).toEqual(expect.objectContaining({ code: 'INVALID_RULES', field: 'rules.0.bankId' }));
        expect(prisma.questionBank.findFirst.mock.calls[0][0].where).toEqual({ id: 77, organizationId: 1, createdById: 20, status: 'active' });
        prisma.quiz.findFirst.mockResolvedValue({ ...quizRow(0), course: { id: 50n, createdById: 99n } });
        const notMine = await rulesRoute.PUT(req('PUT', { rules: [] }), params({ quizId: '4' }));
        expect(notMine.status).toBe(404);
    });

    test('valid rules replace the old ones in a transaction and are audited', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0));
        prisma.questionBank.findFirst.mockResolvedValue({ id: 5n });
        prisma.questionBankCategory.findFirst.mockResolvedValue({ id: 3n });
        prisma.bankQuestion.findMany
            .mockResolvedValueOnce([{ id: 9n, exclusionGroup: null }])
            .mockResolvedValue(Array.from({ length: 10 }, () => ({ exclusionGroup: null })));
        const response = await rulesRoute.PUT(req('PUT', { fixedQuestionIds: [9], rules: [{ bankId: 5, categoryId: 3, difficulty: 'easy', count: 3 }], reviewMode: 'answers' }), params({ quizId: '4' }));
        expect(response.status).toBe(200);
        expect(prisma.quizDrawRule.deleteMany).toHaveBeenCalledWith({ where: { quizId: 4 } });
        expect(prisma.quizDrawRule.createMany.mock.calls[0][0].data).toEqual([{ bankId: 5, categoryId: 3, difficulty: 'easy', count: 3, orderNo: 1, quizId: 4 }]);
        expect(prisma.quiz.update).toHaveBeenCalledWith({ where: { id: 4 }, data: { reviewMode: 'answers' } });
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entity: 'QUIZ' }));
    });

    test('4b item 4: a course without a section gets an assessment section for its quiz; others need a manageable course', async () => {
        prisma.course.findFirst.mockResolvedValue({ id: 50n, createdById: 20n });
        prisma.section.findFirst.mockResolvedValue(null);
        prisma.section.create.mockResolvedValue({ id: 88n });
        prisma.quiz.create.mockResolvedValue({ id: 4n });
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0));
        const noSection = await quizzesRoute.POST(req('POST', { courseId: 50, title: 'สอบ', passingScore: 60 }));
        expect(noSection.status).toBeLessThan(300);
        expect(prisma.section.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ courseId: 50, sectionType: 'quiz', isPublic: false }) }));
        expect(prisma.quiz.create.mock.calls[0][0].data.sectionId).toBe(88n);
        as({ uid: 21, role: 'instructor', isAdmin: false });
        const forbidden = await quizzesRoute.POST(req('POST', { courseId: 50, title: 'สอบ', passingScore: 60 }));
        expect(forbidden.status).toBe(403);
        expect((await forbidden.json()).error.code).toBe('COURSE_FORBIDDEN');
    });
});

describe('4b item 4: exam set options', () => {
    const quiz = { id: 4n, title: 'สอบ', status: 'published', courseId: 46n, passingScore: '60', course: { title: 'คอร์ส' }, drawRules: [{ count: 3 }, { count: 2 }], _count: { fixedQuestions: 1 } };
    test("admins list the organization's bank-backed quizzes with their question count", async () => {
        prisma.quiz.findMany.mockResolvedValue([quiz]);
        const body = await (await examSetsRoute.GET(req('GET'))).json();
        expect(body.items).toEqual([{ id: 4, title: 'สอบ', status: 'published', courseId: 46, courseTitle: 'คอร์ส', passingScore: 60, questionCount: 6 }]);
        const { where } = prisma.quiz.findMany.mock.calls[0][0];
        expect(where.course).toEqual({ organization_id: 1 });
        expect(where.OR).toBeUndefined();
    });
    test('instructors see only quizzes of courses they created; learners are refused', async () => {
        as(INSTRUCTOR);
        prisma.quiz.findMany.mockResolvedValue([]);
        await examSetsRoute.GET(req('GET'));
        expect(prisma.quiz.findMany.mock.calls[0][0].where.course).toEqual({ organization_id: 1, createdById: 20 });
        as(LEARNER);
        expect((await examSetsRoute.GET(req('GET'))).status).toBe(403);
    });
});

describe('batch 2 quiz and bank list contracts', () => {
    const quizRow = (attempts = 0) => ({ id: 4n, courseId: 50n, sectionId: 1n, title: 'สอบ', passingScore: '60', timeLimitMin: 30, maxAttempts: 2, status: 'published', shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score', course: { id: 50n, createdById: 20n }, drawRules: [], fixedQuestions: [{ bankQuestionId: 9n, orderNo: 1 }], _count: { quiz_attempts: attempts, questions: 0 } });
    test('bank list applies literal search and database paging', async () => {
        prisma.questionBank.findMany.mockResolvedValue([]); prisma.questionBank.count.mockResolvedValue(0);
        const response = await banksRoute.GET(req('GET', undefined, { url: 'http://localhost/api/admin/question-bank/banks?q=a%25_&page=2&pageSize=10' }));
        expect(response.status).toBe(200);
        expect(prisma.questionBank.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
        expect(JSON.stringify(prisma.questionBank.findMany.mock.calls[0][0].where)).toContain('a\\\\%\\\\_');
    });
    test('quiz PATCH validates scalar settings, and DELETE archives only an unattempted quiz', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0)); prisma.quiz.update.mockResolvedValue({ id: 4n }); prisma.bankQuestion.findMany.mockResolvedValue([QUESTION]);
        expect((await quizRoute.PATCH(req('PATCH', { title: 'ชื่อใหม่', passingScore: 70, timeLimitMin: null }), params({ quizId: '4' }))).status).toBe(200);
        expect(prisma.quiz.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ title: 'ชื่อใหม่', passingScore: 70, timeLimitMin: null }) }));
        prisma.quiz.update.mockClear();
        expect((await quizRoute.DELETE(req('DELETE'), params({ quizId: '4' }))).status).toBe(200);
        expect(prisma.quiz.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'archived' } }));
        prisma.quiz.findFirst.mockResolvedValue(quizRow(1));
        const blocked = await quizRoute.DELETE(req('DELETE'), params({ quizId: '4' }));
        expect(blocked.status).toBe(409); expect((await blocked.json()).error.code).toBe('QUIZ_IN_USE');
    });
    test('staff get fixed-question metadata but no answer key', async () => {
        prisma.quiz.findFirst.mockResolvedValue(quizRow(0)); prisma.bankQuestion.findMany.mockResolvedValue([QUESTION]);
        const body = await (await quizRoute.GET(req('GET'), params({ quizId: '4' }))).json();
        expect(body.quiz.fixedQuestions).toEqual([{ id: 9, stem: QUESTION.stem, type: QUESTION.type, difficulty: QUESTION.difficulty }]);
        expect(JSON.stringify(body.quiz.fixedQuestions)).not.toContain('answerKey');
    });
});

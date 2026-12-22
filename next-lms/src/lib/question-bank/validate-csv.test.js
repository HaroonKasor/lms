/** @jest-environment node */
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
import { isContentChange, validateBankInput, validateCategoryInput, validateQuestionInput } from './validate';
import { analyseImport, importTemplateCsv, questionsToCsv, rowToQuestionBody } from './csv';

const THAI = /[฀-๿]/;
const valid = {
    single_choice: { type: 'single_choice', stem: 'ข้อใดถูก', options: [{ id: 'a', text: 'หนึ่ง' }, { id: 'b', text: 'สอง' }], answerKey: { correct: ['b'] } },
    multiple_choice: { type: 'multiple_choice', stem: 'เลือกทั้งหมดที่ถูก', options: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }, { id: 'c', text: '3' }], answerKey: { correct: ['a', 'c'] } },
    true_false: { type: 'true_false', stem: 'จริงหรือไม่', answerKey: { correct: ['true'] } },
    fill_blank: { type: 'fill_blank', stem: 'Ctrl + ___ คือบันทึก', answerKey: { accepted: ['S', 's'] } },
    matching: { type: 'matching', stem: 'จับคู่', options: { left: [{ id: 'l1', text: 'A' }, { id: 'l2', text: 'B' }], right: [{ id: 'r1', text: '1' }, { id: 'r2', text: '2' }, { id: 'r3', text: '3' }] }, answerKey: { pairs: { l1: 'r2', l2: 'r1' } } },
};

describe('question validation', () => {
    test.each(Object.keys(valid))('accepts a valid %s', (type) => {
        const data = validateQuestionInput(valid[type]);
        expect(data).toEqual(expect.objectContaining({ type, difficulty: 'medium', points: 1, tags: [], exclusionGroup: null }));
    });

    test.each([
        [{ ...valid.single_choice, type: 'essay' }, 'INVALID_TYPE', 'type'],
        [{ ...valid.single_choice, difficulty: 'expert' }, 'INVALID_DIFFICULTY', 'difficulty'],
        [{ ...valid.single_choice, stem: '   ' }, 'INVALID_STEM', 'stem'],
        [{ ...valid.single_choice, stem: 'x'.repeat(4001) }, 'INVALID_STEM', 'stem'],
        [{ ...valid.single_choice, options: [{ id: 'a', text: 'x' }] }, 'INVALID_OPTIONS', 'options'],
        [{ ...valid.single_choice, options: [{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }] }, 'INVALID_OPTIONS', 'options.1.id'],
        [{ ...valid.single_choice, answerKey: { correct: ['a', 'b'] } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.single_choice, answerKey: { correct: ['z'] } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.multiple_choice, answerKey: { correct: [] } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.true_false, answerKey: { correct: ['yes'] } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.fill_blank, answerKey: { accepted: [] } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.matching, answerKey: { pairs: { l1: 'r1', l2: 'r1' } } }, 'INVALID_ANSWER_KEY', 'answerKey'],
        [{ ...valid.matching, options: { left: valid.matching.options.left, right: [{ id: 'r1', text: '1' }] } }, 'INVALID_OPTIONS', 'options.right'],
        [{ ...valid.single_choice, points: 0 }, 'INVALID_POINTS', 'points'],
        [{ ...valid.single_choice, points: 1.234 }, 'INVALID_POINTS', 'points'],
        // QA round 2 F17: strict JSON type, a numeric string is refused.
        [{ ...valid.single_choice, points: '1' }, 'INVALID_POINTS', 'points'],
        [{ ...valid.single_choice, points: true }, 'INVALID_POINTS', 'points'],
        [{ ...valid.single_choice, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, 'INVALID_TAGS', 'tags'],
        [{ ...valid.single_choice, exclusionGroup: 'bad group!' }, 'INVALID_EXCLUSION_GROUP', 'exclusionGroup'],
        [{ ...valid.single_choice, mediaUrl: 'https://evil.example/x.png' }, 'INVALID_MEDIA_URL', 'mediaUrl'],
        [{ ...valid.single_choice, mediaUrl: '//evil.example/x.png' }, 'INVALID_MEDIA_URL', 'mediaUrl'],
        [{ ...valid.single_choice, status: 'deleted' }, 'INVALID_STATUS', 'status'],
    ])('rejects %#: %s', (input, code, field) => {
        expect(() => validateQuestionInput(input)).toThrow(expect.objectContaining({ code, field }));
        try { validateQuestionInput(input); } catch (error) { expect(error.message).toMatch(THAI); }
    });

    test('content changes are detected; tag-only changes are not', () => {
        const before = { ...validateQuestionInput(valid.single_choice), points: '1.00' };
        expect(isContentChange(before, { ...before, points: 1, tags: ['x'] })).toBe(false);
        expect(isContentChange(before, { ...before, stem: 'ใหม่' })).toBe(true);
        expect(isContentChange(before, { ...before, answerKey: { correct: ['a'] } })).toBe(true);
    });

    test('bank and category input', () => {
        expect(validateBankInput({ title: ' คลัง ' })).toEqual({ title: 'คลัง' });
        expect(() => validateBankInput({ title: '' })).toThrow(expect.objectContaining({ code: 'INVALID_TITLE' }));
        expect(() => validateBankInput({ status: 'gone' }, { partial: true })).toThrow(expect.objectContaining({ code: 'INVALID_STATUS' }));
        expect(validateCategoryInput({ name: 'Excel', sortOrder: 3 })).toEqual({ name: 'Excel', sortOrder: 3 });
        expect(() => validateCategoryInput({ name: 'x', sortOrder: -1 })).toThrow(expect.objectContaining({ code: 'INVALID_SORT_ORDER' }));
    });
});

describe('CSV import analysis', () => {
    test('the template imports cleanly with every type and reports new categories', () => {
        const report = analyseImport(importTemplateCsv(), ['Excel พื้นฐาน']);
        expect(report.totals).toEqual({ rows: 5, valid: 5, errors: 0, newCategories: 2 });
        expect(report.rows.map((row) => row.type)).toEqual(['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching']);
        expect(report.newCategories.sort()).toEqual(['PDPA', 'ความปลอดภัย'].sort());
        const matching = report.rows[4].data;
        expect(matching.options.right).toHaveLength(3);
        expect(matching.answerKey.pairs).toEqual({ l1: 'r1', l2: 'r2' });
    });

    test('row errors carry line, code and Thai message; nothing is dropped silently', () => {
        const csv = 'category,type,stem,option_a,option_b,answer\r\nA,single_choice,ข้อหนึ่ง,x,y,C\r\nA,essay,ข้อสอง,,,\r\n,true_false,ข้อสาม,,,ถูก\r\nA,true_false,ข้อสี่,,,ถูก\r\n';
        const report = analyseImport(csv, ['A']);
        expect(report.totals).toEqual({ rows: 4, valid: 1, errors: 3, newCategories: 0 });
        expect(report.rows[0]).toEqual(expect.objectContaining({ line: 2, status: 'ERROR', messages: [expect.objectContaining({ code: 'INVALID_ANSWER_KEY', message: expect.stringMatching(THAI) })] }));
        expect(report.rows[1].messages[0].code).toBe('INVALID_TYPE');
        expect(report.rows[2].messages[0].code).toBe('INVALID_CATEGORY');
        expect(report.rows[3].status).toBe('READY');
    });

    test.each([
        ['', 'EMPTY_FILE'],
        ['category,type,stem,answer\r\n', 'EMPTY_FILE'],
        ['category,type,answer\r\nA,true_false,true\r\n', 'MISSING_COLUMNS'],
        ['category,type,stem,answer\r\n"A,true_false,x,true\r\n', 'INVALID_FILE'],
        [`category,type,stem,answer\r\n${'A,true_false,x,true\r\n'.repeat(1001)}`, 'TOO_MANY_ROWS'],
    ])('file-level error %#', (csv, code) => {
        expect(() => analyseImport(csv, [])).toThrow(expect.objectContaining({ code }));
    });

    test('formula-looking cells stay text on import and are neutralised on export', () => {
        const report = analyseImport('category,type,stem,answer\r\nA,fill_blank,=HYPERLINK("x"),=1+1\r\n', ['A']);
        expect(report.rows[0].data.stem).toBe('=HYPERLINK("x")');
        const csv = questionsToCsv([{ ...report.rows[0].data, categoryName: 'A' }]);
        expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    });

    test('export → import round-trips every type', () => {
        const questions = Object.values(valid).map((input) => ({ ...validateQuestionInput(input), categoryName: 'หมวด' }));
        const report = analyseImport(questionsToCsv(questions), ['หมวด']);
        expect(report.totals.errors).toBe(0);
        report.rows.forEach((row, index) => {
            expect(row.data.type).toBe(questions[index].type);
            expect(row.data.stem).toBe(questions[index].stem);
        });
        expect(report.rows[2].data.answerKey).toEqual({ correct: ['true'] });
        expect(report.rows[3].data.answerKey).toEqual({ accepted: ['S', 's'] });
        expect(report.rows[1].data.answerKey).toEqual({ correct: ['a', 'c'] });
    });

    test('matching cells without => are invalid', () => {
        expect(() => validateQuestionInput(rowToQuestionBody({ type: 'matching', stem: 'x', option_a: 'no arrow', option_b: 'a => b' }))).toThrow(expect.objectContaining({ code: 'INVALID_OPTIONS' }));
    });
});

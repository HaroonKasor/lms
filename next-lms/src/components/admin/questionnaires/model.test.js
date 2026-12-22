import {
    addQuestion,
    blankForm,
    blankQuestion,
    choiceRows,
    duplicateQuestion,
    formFromApi,
    moveQuestion,
    moveSection,
    numbering,
    payloadFrom,
    removeQuestion,
    scaleRows,
    validate,
} from './model';

const api = {
    title: 'แบบประเมิน',
    enabled: true,
    requiredForCertificate: true,
    sections: [
        {
            id: 2,
            title: 'ส่วน ข',
            order: 2,
            questions: [{ id: 30, type: 'TEXT', text: 'ข้อเสนอแนะ', required: false, order: 1, options: [] }],
        },
        {
            id: 1,
            title: 'ส่วน ก',
            order: 1,
            questions: [
                { id: 11, type: 'CHOICE', text: 'แนะนำไหม', required: true, order: 2, options: [{ id: 5, label: 'ไม่', order: 2 }, { id: 4, label: 'ใช่', order: 1 }] },
                { id: 10, type: 'SCALE', text: 'เข้าใจง่าย', required: true, order: 1, scaleMinLabel: 'น้อย', scaleMaxLabel: 'มาก', options: [] },
            ],
        },
    ],
};

describe('API ⇄ builder', () => {
    test('formFromApi orders sections, questions and options by `order`', () => {
        const form = formFromApi(api);
        expect(form.sections.map((s) => s.title)).toEqual(['ส่วน ก', 'ส่วน ข']);
        expect(form.sections[0].questions.map((x) => x.id)).toEqual([10, 11]);
        expect(form.sections[0].questions[1].options.map((o) => o.label)).toEqual(['ใช่', 'ไม่']);
    });

    test('payloadFrom keeps ids for PUT, drops them for POST, sends only the fields of each type', () => {
        const form = formFromApi(api);
        const put = payloadFrom(form, { withIds: true });
        expect(put.sections[0]).toEqual({
            id: 1,
            title: 'ส่วน ก',
            questions: [
                { id: 10, type: 'SCALE', text: 'เข้าใจง่าย', required: true, scaleMinLabel: 'น้อย', scaleMaxLabel: 'มาก' },
                { id: 11, type: 'CHOICE', text: 'แนะนำไหม', required: true, options: [{ id: 4, label: 'ใช่' }, { id: 5, label: 'ไม่' }] },
            ],
        });
        expect(put.sections[1].questions[0]).toEqual({ id: 30, type: 'TEXT', text: 'ข้อเสนอแนะ', required: false });
        const post = payloadFrom(form, { withIds: false });
        expect(JSON.stringify(post)).not.toMatch(/"id"/);
    });
});

describe('validation (limits from the spec)', () => {
    test('a blank form needs a title and question text', () => {
        const form = blankForm();
        const errors = validate(form);
        expect(errors.title).toBeDefined();
        expect(errors[`q:${form.sections[0].questions[0].key}`]).toBeDefined();
    });

    test('no questions, too many questions, choice options 2–10 and labels, scale labels ≤ 40', () => {
        expect(validate({ ...blankForm(), title: 'ก', sections: [{ key: 's', id: null, title: '', questions: [] }] }).structure).toBe('ต้องมีคำถามอย่างน้อย 1 ข้อ');
        const many = Array.from({ length: 51 }, () => ({ ...blankQuestion('TEXT'), text: 'ก' }));
        expect(validate({ ...blankForm(), title: 'ก', sections: [{ key: 's', id: null, title: '', questions: many }] }).structure).toBe('มีคำถามได้ไม่เกิน 50 ข้อ');
        const choice = { ...blankQuestion('CHOICE'), text: 'ก' };
        choice.options = [choice.options[0]];
        const scale = { ...blankQuestion('SCALE'), text: 'ข', scaleMinLabel: 'x'.repeat(41) };
        const errors = validate({ ...blankForm(), title: 'ก', sections: [{ key: 's', id: null, title: '', questions: [choice, scale] }] });
        expect(errors[`q:${choice.key}:options`]).toBe('ต้องมีตัวเลือก 2–10 ตัว');
        expect(errors[`o:${choice.options[0].key}`]).toBeDefined();
        expect(errors[`q:${scale.key}:min`]).toBe('ป้ายยาวไม่เกิน 40 ตัว');
    });

    test('a valid form has no errors', () => {
        expect(validate(formFromApi(api))).toEqual({});
    });
});

describe('editing', () => {
    test('moveQuestion swaps inside a section and crosses section edges', () => {
        let form = formFromApi(api);
        const [first, second] = form.sections[0].questions;
        form = moveQuestion(form, first.key, 1);
        expect(form.sections[0].questions.map((x) => x.key)).toEqual([second.key, first.key]);
        form = moveQuestion(form, first.key, 1); // last of section 1 → first of section 2
        expect(form.sections[0].questions.map((x) => x.key)).toEqual([second.key]);
        expect(form.sections[1].questions[0].key).toBe(first.key);
        expect(moveQuestion(form, second.key, -1)).toBe(form); // first overall stays
    });

    test('moveSection, duplicate (no ids), remove, add, numbering across sections', () => {
        let form = formFromApi(api);
        form = moveSection(form, form.sections[1].key, -1);
        expect(form.sections[0].title).toBe('ส่วน ข');
        const choice = form.sections[1].questions[1];
        form = duplicateQuestion(form, choice.key);
        const copy = form.sections[1].questions[2];
        expect(copy.id).toBeNull();
        expect(copy.options.every((o) => o.id === null)).toBe(true);
        expect(copy.options.map((o) => o.label)).toEqual(['ใช่', 'ไม่']);
        form = removeQuestion(form, choice.key);
        expect(form.sections[1].questions).toHaveLength(2);
        const { form: added, question } = addQuestion(form, 'CHOICE');
        expect(added.sections[1].questions.at(-1)).toBe(question);
        expect(question.options).toHaveLength(2);
        expect([...numbering(added).values()]).toEqual([1, 2, 3, 4]);
    });
});

describe('results', () => {
    test('scaleRows 5→1 with shares; choiceRows totals', () => {
        const { rows, total } = scaleRows({ 1: 0, 2: 1, 3: 0, 4: 1, 5: 2 });
        expect(total).toBe(4);
        expect(rows.map((r) => [r.score, r.share])).toEqual([[5, 50], [4, 25], [3, 0], [2, 25], [1, 0]]);
        expect(choiceRows([{ optionId: 1, label: 'ใช่', count: 3 }, { optionId: 2, label: 'ไม่', count: 1 }]).rows.map((r) => r.share)).toEqual([75, 25]);
        expect(choiceRows(null)).toEqual({ rows: [], total: 0 });
    });
});

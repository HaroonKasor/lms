/** @jest-environment node */
import {
    cleanResponse, correctAnswerOf, createRng, drawQuestions, gradeQuestion, itemAnalysis, learnerQuestionView,
    legacyToBankShape, scoreOf, shuffle, snapshotQuestion,
} from './engine';

const pool = (prefix, n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, ...extra }));

describe('seeded draw', () => {
    test('the same seed gives the same draw; different seeds differ', () => {
        const rules = [{ count: 5, candidates: pool('q', 30) }];
        const a = drawQuestions({ rules, rng: createRng(42) }).map((q) => q.id);
        const b = drawQuestions({ rules, rng: createRng(42) }).map((q) => q.id);
        const c = drawQuestions({ rules, rng: createRng(43) }).map((q) => q.id);
        expect(a).toEqual(b);
        expect(a).not.toEqual(c);
    });

    test('every draw honours counts, pools, fixed-first and no duplicates (200 seeds)', () => {
        const easy = pool('e', 10);
        const hard = pool('h', 6);
        const both = [...easy, ...hard];
        for (let seed = 1; seed <= 200; seed += 1) {
            const drawn = drawQuestions({
                fixed: [{ id: 'f1' }, { id: 'f2' }],
                rules: [{ count: 3, candidates: easy }, { count: 2, candidates: hard }, { count: 4, candidates: both }],
                rng: createRng(seed),
            });
            const ids = drawn.map((q) => q.id);
            expect(ids.slice(0, 2)).toEqual(['f1', 'f2']);
            expect(ids).toHaveLength(11);
            expect(new Set(ids).size).toBe(11);
            expect(ids.slice(2, 5).every((id) => id.startsWith('e'))).toBe(true);
            expect(ids.slice(5, 7).every((id) => id.startsWith('h'))).toBe(true);
        }
    });

    test('the draw is roughly uniform over the pool', () => {
        const counts = new Map();
        const candidates = pool('q', 10);
        for (let seed = 1; seed <= 2000; seed += 1) {
            for (const q of drawQuestions({ rules: [{ count: 1, candidates }], rng: createRng(seed) })) counts.set(q.id, (counts.get(q.id) || 0) + 1);
        }
        for (const q of candidates) expect(counts.get(q.id)).toBeGreaterThan(120); // expected 200 each
    });

    test('at most one question per exclusion group', () => {
        const candidates = [{ id: 'a', exclusionGroup: 'g1' }, { id: 'b', exclusionGroup: 'g1' }, { id: 'c', exclusionGroup: 'g1' }, { id: 'd' }, { id: 'e' }];
        for (let seed = 1; seed <= 50; seed += 1) {
            const drawn = drawQuestions({ rules: [{ count: 3, candidates }], rng: createRng(seed) });
            expect(drawn.filter((q) => q.exclusionGroup === 'g1')).toHaveLength(1);
        }
        expect(() => drawQuestions({ rules: [{ count: 4, candidates }], rng: createRng(1) })).toThrow(expect.objectContaining({ code: 'INSUFFICIENT_QUESTIONS', ruleIndex: 0 }));
    });

    test('a shortfall names the rule; fixed questions are not drawn again', () => {
        expect(() => drawQuestions({ fixed: [{ id: 'q1' }], rules: [{ count: 3, candidates: pool('q', 3) }], rng: createRng(1) }))
            .toThrow(expect.objectContaining({ code: 'INSUFFICIENT_QUESTIONS' }));
    });

    test('shuffleQuestions shuffles the whole list including fixed questions', () => {
        const orders = new Set();
        for (let seed = 1; seed <= 20; seed += 1) {
            orders.add(drawQuestions({ fixed: pool('f', 4), rules: [], rng: createRng(seed), shuffleQuestions: true }).map((q) => q.id).join());
        }
        expect(orders.size).toBeGreaterThan(1);
    });
});

describe('snapshot', () => {
    const choice = { type: 'single_choice', stem: 'S', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }, { id: 'd', text: 'D' }], answerKey: { correct: ['b'] }, points: '2.00' };

    test('keeps option order unless shuffleOptions; ids are kept', () => {
        expect(snapshotQuestion(choice, { rng: createRng(1) }).options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
        const shuffled = new Set();
        for (let seed = 1; seed <= 20; seed += 1) shuffled.add(snapshotQuestion(choice, { rng: createRng(seed), shuffleOptions: true }).options.map((o) => o.id).join());
        expect(shuffled.size).toBeGreaterThan(1);
        expect(snapshotQuestion(choice, { rng: createRng(1) }).points).toBe(2);
    });

    test('matching right side is always shuffled', () => {
        const matching = { type: 'matching', stem: 'M', options: { left: pool('l', 4).map((x) => ({ ...x, text: x.id })), right: pool('r', 5).map((x) => ({ ...x, text: x.id })) }, answerKey: { pairs: { l1: 'r1', l2: 'r2', l3: 'r3', l4: 'r4' } } };
        const orders = new Set();
        for (let seed = 1; seed <= 20; seed += 1) orders.add(snapshotQuestion(matching, { rng: createRng(seed) }).options.right.map((o) => o.text).join());
        expect(orders.size).toBeGreaterThan(1);
    });

    test('legacy rows map to bank shapes; essay is skipped', () => {
        expect(legacyToBankShape({ id: 3, questionText: 'Q', question_type: 'single_choice', choicesJson: ['x', 'y'], correct_answer_ids: ['1'] }))
            .toEqual(expect.objectContaining({ type: 'single_choice', options: [{ id: '0', text: 'x' }, { id: '1', text: 'y' }], answerKey: { correct: ['1'] }, legacyQuestionId: 3 }));
        expect(legacyToBankShape({ id: 4, questionText: 'Q', question_type: 'short_answer', choicesJson: [], correct_answer_ids: ['abc'] }).type).toBe('fill_blank');
        expect(legacyToBankShape({ id: 5, questionText: 'Q', question_type: 'essay' })).toBeNull();
    });
});

describe('grading every type (all-or-nothing)', () => {
    const cases = [
        [{ type: 'single_choice', answerKey: { correct: ['b'] } }, { optionId: 'b' }, { optionId: 'a' }],
        [{ type: 'true_false', answerKey: { correct: ['false'] } }, { optionId: 'false' }, { optionId: 'true' }],
        [{ type: 'multiple_choice', answerKey: { correct: ['a', 'c'] } }, { optionIds: ['c', 'a'] }, { optionIds: ['a'] }],
        [{ type: 'multiple_choice', answerKey: { correct: ['a', 'c'] } }, { optionIds: ['a', 'c'] }, { optionIds: ['a', 'b', 'c'] }],
        [{ type: 'fill_blank', answerKey: { accepted: ['VLOOKUP', 'ค้นหา  แนวตั้ง'] } }, { text: '  vlookup ' }, { text: 'hlookup' }],
        [{ type: 'fill_blank', answerKey: { accepted: ['ค้นหา แนวตั้ง'] } }, { text: 'ค้นหา   แนวตั้ง' }, { text: '' }],
        [{ type: 'matching', answerKey: { pairs: { l1: 'r2', l2: 'r1' } } }, { pairs: { l1: 'r2', l2: 'r1' } }, { pairs: { l1: 'r2' } }],
    ];
    test.each(cases)('%o', (snapshot, right, wrong) => {
        expect(gradeQuestion({ ...snapshot, points: 2 }, right)).toEqual({ isCorrect: true, pointsAwarded: 2 });
        expect(gradeQuestion({ ...snapshot, points: 2 }, wrong)).toEqual({ isCorrect: false, pointsAwarded: 0 });
        expect(gradeQuestion({ ...snapshot, points: 2 }, null)).toEqual({ isCorrect: false, pointsAwarded: 0 });
    });

    test('scores are weighted by points', () => {
        expect(scoreOf([{ points: 1, pointsAwarded: 1, isCorrect: true }, { points: 3, pointsAwarded: 0, isCorrect: false }]))
            .toEqual({ pointsTotal: 4, pointsEarned: 1, correct: 1, total: 2, score: 25 });
    });
});

describe('response validation', () => {
    const choice = { options: [{ id: 'a' }, { id: 'b' }] };
    test('rejects ids outside the snapshot and wrong shapes', () => {
        expect(() => cleanResponse('single_choice', { optionId: 'z' }, choice)).toThrow(expect.objectContaining({ code: 'INVALID_ANSWERS' }));
        expect(() => cleanResponse('multiple_choice', { optionIds: ['a', 'a'] }, choice)).toThrow();
        expect(() => cleanResponse('fill_blank', { text: 'x'.repeat(501) }, {})).toThrow();
        expect(() => cleanResponse('matching', { pairs: { l9: 'r1' } }, { options: { left: [{ id: 'l1' }], right: [{ id: 'r1' }] } })).toThrow();
        expect(() => cleanResponse('single_choice', ['a'], choice)).toThrow();
        expect(cleanResponse('true_false', { optionId: 'true', extra: 1 }, {})).toEqual({ optionId: 'true' });
        expect(cleanResponse('single_choice', null, choice)).toBeNull();
    });
});

describe('learner view secrecy', () => {
    const row = { id: 7n, seq: 1, type: 'single_choice', stem: 'S', options: [{ id: 'a', text: 'A', correct: true }], answerKey: { correct: ['a'] }, explanation: 'because', points: '1', response: null, isCorrect: true, pointsAwarded: '1' };
    test('before submit: no key, correctness or explanation, and no extra option fields', () => {
        const view = learnerQuestionView(row, { submitted: false, reviewMode: 'answers' });
        expect(JSON.stringify(view)).not.toMatch(/answerKey|correct|explanation|isCorrect|because/);
        expect(view.options).toEqual([{ id: 'a', text: 'A' }]);
    });
    test('after submit, by review mode', () => {
        expect(learnerQuestionView(row, { submitted: true, reviewMode: 'none' })).not.toHaveProperty('isCorrect');
        expect(learnerQuestionView(row, { submitted: true, reviewMode: 'score' })).toEqual(expect.objectContaining({ isCorrect: true }));
        expect(learnerQuestionView(row, { submitted: true, reviewMode: 'score' })).not.toHaveProperty('correctAnswer');
        expect(learnerQuestionView(row, { submitted: true, reviewMode: 'answers' })).toEqual(expect.objectContaining({ correctAnswer: { optionId: 'a' }, explanation: 'because' }));
    });
    test('true/false gets the Thai options; matching gets left/right only', () => {
        expect(learnerQuestionView({ ...row, type: 'true_false', options: null }).options).toEqual([{ id: 'true', text: 'ถูก' }, { id: 'false', text: 'ผิด' }]);
        const view = learnerQuestionView({ ...row, type: 'matching', options: { left: [{ id: 'l1', text: 'L' }], right: [{ id: 'r1', text: 'R' }] } });
        expect(view.matching).toEqual({ left: [{ id: 'l1', text: 'L' }], right: [{ id: 'r1', text: 'R' }] });
        expect(view).not.toHaveProperty('options');
    });
    test('correctAnswerOf for each type', () => {
        expect(correctAnswerOf({ type: 'fill_blank', answerKey: { accepted: ['x'] } })).toEqual({ accepted: ['x'] });
        expect(correctAnswerOf({ type: 'matching', answerKey: { pairs: { l1: 'r1' } } })).toEqual({ pairs: { l1: 'r1' } });
    });
});

describe('item analysis', () => {
    test('correct rate and upper-lower discrimination', () => {
        const attempts = Array.from({ length: 20 }, (_, i) => ({
            score: i * 5,
            questions: [
                { key: 'b1', isCorrect: i >= 10, meta: { bankQuestionId: 1 } }, // only strong learners
                { key: 'b2', isCorrect: true, meta: { bankQuestionId: 2 } }, // everyone
            ],
        }));
        const result = itemAnalysis(attempts);
        expect(result.attempts).toBe(20);
        const [q1, q2] = [result.items.find((i) => i.bankQuestionId === 1), result.items.find((i) => i.bankQuestionId === 2)];
        expect(q1).toEqual(expect.objectContaining({ responses: 20, correctRate: 0.5, discrimination: 1, lowSample: true }));
        expect(q2).toEqual(expect.objectContaining({ correctRate: 1, discrimination: 0 }));
    });
    test('discrimination is null under 10 attempts', () => {
        expect(itemAnalysis([{ score: 50, questions: [{ key: 'x', isCorrect: true, meta: {} }] }]).items[0].discrimination).toBeNull();
    });
});

test('shuffle is a permutation', () => {
    const list = [1, 2, 3, 4, 5];
    expect(shuffle(list, createRng(9)).sort()).toEqual(list);
});

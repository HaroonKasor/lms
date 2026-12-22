/** @jest-environment node */
// Security review M3: matching right-hand ids no longer give the key away.
import { cleanResponse, correctAnswerOf, createRng, gradeQuestion, learnerQuestionView, snapshotQuestion } from './engine';

const MATCHING = {
    type: 'matching',
    stem: 'จับคู่',
    options: { left: [{ id: 'l1', text: 'A' }, { id: 'l2', text: 'B' }, { id: 'l3', text: 'C' }], right: [{ id: 'r1', text: '1' }, { id: 'r2', text: '2' }, { id: 'r3', text: '3' }, { id: 'r4', text: 'decoy' }] },
    answerKey: { pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } },
    points: 1,
};
const byText = (snapshot, text) => snapshot.options.right.find((item) => item.text === text).id;

test('the learner sees opaque right-hand ids that differ per attempt; the bank key is not changed', () => {
    const a = snapshotQuestion(MATCHING, { rng: createRng(1) });
    const b = snapshotQuestion(MATCHING, { rng: createRng(1) });
    const view = learnerQuestionView({ id: 1, seq: 1, ...a });
    expect(view.matching.right.map((item) => item.id).some((id) => /^r\d+$/.test(id))).toBe(false);
    expect(view.matching.right.every((item) => /^m[0-9a-f]{12}$/.test(item.id))).toBe(true);
    expect(new Set(view.matching.right.map((item) => item.id)).size).toBe(4);
    expect(a.options.right.map((item) => item.id)).not.toEqual(b.options.right.map((item) => item.id));
    expect(JSON.stringify(view)).not.toMatch(/"r[1-4]"|answerKey|pairs/);
    expect(MATCHING.answerKey.pairs).toEqual({ l1: 'r1', l2: 'r2', l3: 'r3' });
});

test('grading uses the attempt mapping: right answer by text passes, the old lN->rN guess fails', () => {
    const snapshot = snapshotQuestion(MATCHING, { rng: createRng(7) });
    const right = cleanResponse('matching', { pairs: { l1: byText(snapshot, '1'), l2: byText(snapshot, '2'), l3: byText(snapshot, '3') } }, snapshot);
    expect(gradeQuestion(snapshot, right).isCorrect).toBe(true);
    expect(() => cleanResponse('matching', { pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } }, snapshot)).toThrow(expect.objectContaining({ code: 'INVALID_ANSWERS' }));
    const wrong = { pairs: { l1: byText(snapshot, '2'), l2: byText(snapshot, '1'), l3: byText(snapshot, '3') } };
    expect(gradeQuestion(snapshot, wrong).isCorrect).toBe(false);
    // Review "answers" shows the attempt's own ids.
    expect(correctAnswerOf(snapshot).pairs.l1).toBe(byText(snapshot, '1'));
});

test('an attempt snapshotted before M3 (original ids) still grades', () => {
    const legacySnapshot = { ...MATCHING, options: { left: MATCHING.options.left, right: MATCHING.options.right } };
    expect(gradeQuestion(legacySnapshot, { pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } }).isCorrect).toBe(true);
});

test('choice questions keep their ids', () => {
    const choice = { type: 'single_choice', stem: 'Q', options: [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }], answerKey: { correct: ['b'] } };
    expect(snapshotQuestion(choice, { rng: createRng(1) }).options.map((o) => o.id)).toEqual(['a', 'b']);
});

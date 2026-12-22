/** @jest-environment node */
import { answeredCount, answersPayload, assessmentReducer as reduce, initialState, skillRows } from './machine';

const run = (actions, state = initialState) => actions.reduce(reduce, state);
const QUESTIONS = [{ id: 11 }, { id: 12 }, { id: 13 }];

describe('assessment state machine', () => {
    it('start → answer → next → back keeps the answer', () => {
        let s = run([{ type: 'START', total: 3 }]);
        expect(s).toMatchObject({ step: 'question', index: 0, total: 3, answers: {} });
        s = run([{ type: 'SELECT', questionId: 11, optionId: 2 }, { type: 'NEXT' }], s);
        expect(s).toMatchObject({ index: 1, answers: { 11: 2 } });
        s = run([{ type: 'BACK' }], s);
        expect(s).toMatchObject({ index: 0, answers: { 11: 2 } });
        s = run([{ type: 'BACK' }], s);
        expect(s.index).toBe(0);
        s = run([{ type: 'SELECT', questionId: 11, optionId: 3 }], s);
        expect(s.answers).toEqual({ 11: 3 });
    });

    it('skip clears that answer and moves on; the last next submits', () => {
        let s = run([{ type: 'START', total: 3 }, { type: 'SELECT', questionId: 11, optionId: 2 }, { type: 'SKIP', questionId: 11 }]);
        expect(s).toMatchObject({ index: 1, answers: {} });
        s = run([{ type: 'NEXT' }, { type: 'SELECT', questionId: 13, optionId: 9 }, { type: 'NEXT' }], s);
        expect(s.step).toBe('submitting');
        expect(answersPayload(s.answers, QUESTIONS)).toEqual([{ questionId: 13, optionId: 9 }]);
    });

    it('quit asks first; cancel keeps everything, confirm resets to the intro', () => {
        let s = run([{ type: 'START', total: 3 }, { type: 'SELECT', questionId: 11, optionId: 2 }, { type: 'ASK_QUIT' }]);
        expect(s.quitOpen).toBe(true);
        expect(answeredCount(s)).toBe(1);
        const kept = run([{ type: 'CANCEL_QUIT' }], s);
        expect(kept).toMatchObject({ step: 'question', quitOpen: false, answers: { 11: 2 } });
        const quit = run([{ type: 'QUIT' }], s);
        expect(quit).toEqual(initialState);
    });

    it('score → result unsaved → save → saved; failures can retry', () => {
        let s = run([{ type: 'START', total: 1 }, { type: 'SELECT', questionId: 11, optionId: 2 }, { type: 'NEXT' }]);
        s = run([{ type: 'FAILED', error: 'x' }], s);
        expect(s).toMatchObject({ step: 'failed', error: 'x' });
        s = run([{ type: 'RETRY' }], s);
        expect(s.step).toBe('submitting');
        s = run([{ type: 'SCORED', result: { skillScores: [] }, saved: false }], s);
        expect(s).toMatchObject({ step: 'result', saved: false });
        s = run([{ type: 'SAVE_START' }], s);
        expect(s.saving).toBe(true);
        s = run([{ type: 'SAVE_FAILED' }], s);
        expect(s).toMatchObject({ saving: false, saved: false });
        s = run([{ type: 'SAVE_START' }, { type: 'SAVED', result: { id: 5 } }], s);
        expect(s).toMatchObject({ saving: false, saved: true, result: { id: 5 } });
    });

    it('a signed-in finish is saved straight away', () => {
        const s = run([{ type: 'START', total: 1 }, { type: 'NEXT' }, { type: 'SCORED', result: {}, saved: true }]);
        expect(s.saved).toBe(true);
    });

    it('restart goes back to question 1 with no answers', () => {
        const s = run([{ type: 'START', total: 2 }, { type: 'SELECT', questionId: 11, optionId: 1 }, { type: 'NEXT' }, { type: 'NEXT' }, { type: 'SCORED', result: {} }, { type: 'RESTART' }]);
        expect(s).toMatchObject({ step: 'question', index: 0, total: 2, answers: {}, result: null });
    });

    it('ignores actions that do not fit the step', () => {
        expect(run([{ type: 'SELECT', questionId: 1, optionId: 1 }])).toBe(initialState);
        expect(run([{ type: 'NEXT' }])).toBe(initialState);
        expect(run([{ type: 'RETRY' }])).toBe(initialState);
        expect(run([{ type: 'NOPE' }])).toBe(initialState);
    });

    it('skillRows names, clamps and orders the API scores; unknown skills are dropped', () => {
        const rows = skillRows(
            [{ skillId: 2, percent: 140, level: 'advanced' }, { skillId: 1, percent: -5, level: 'beginner' }, { skillId: 99, percent: 50 }],
            [{ id: 1, name: 'Excel', sortOrder: 0 }, { id: 2, name: 'อีเมล', sortOrder: 1 }],
        );
        expect(rows).toEqual([
            { id: 1, name: 'Excel', percent: 0, level: 'beginner', order: 0 },
            { id: 2, name: 'อีเมล', percent: 100, level: 'advanced', order: 1 },
        ]);
    });
});

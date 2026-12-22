import { MAX_MESSAGE, finderError, finderReducer, initialFinderState, inputMode, waitText } from './finderMachine';
import { landingStrings } from './strings';

const run = (...actions) => actions.reduce(finderReducer, initialFinderState);

describe('finder state machine', () => {
    it('goes idle → thinking → result and keeps only well-formed cards', () => {
        const thinking = run({ type: 'SUBMIT', message: '  Excel  ' });
        expect(thinking).toEqual({ status: 'thinking', message: 'Excel', result: null, error: null });

        const done = finderReducer(thinking, {
            type: 'SUCCESS',
            data: {
                reply: 'แนะนำ Excel',
                courses: [{ id: 52, title: 'Excel สรุปรายงาน' }, { id: 'x', title: 'bad id' }, { id: 7 }],
                paths: [{ id: '3', title: 'เส้นทาง' }],
                refused: false,
                fallback: false,
            },
        });
        expect(done.status).toBe('result');
        expect(done.result.reply).toBe('แนะนำ Excel');
        expect(done.result.courses.map((c) => c.id)).toEqual([52]);
        expect(done.result.paths).toEqual([{ id: 3, title: 'เส้นทาง' }]);
    });

    it('treats the API fallback payload as the H3b error, and retry goes back to thinking', () => {
        const failed = run({ type: 'SUBMIT', message: 'x #error' }, { type: 'SUCCESS', data: { reply: 'ขออภัย', courses: [], paths: [], fallback: true } });
        expect(failed).toMatchObject({ status: 'error', message: 'x #error', error: { kind: 'failed' } });
        expect(finderReducer(failed, { type: 'SUBMIT', message: failed.message })).toMatchObject({ status: 'thinking', message: 'x #error', error: null });
    });

    it('maps 429 with Retry-After to rateLimited, and the daily cap separately', () => {
        expect(run({ type: 'SUBMIT', message: 'a' }, { type: 'FAILURE', error: { status: 429, code: 'RATE_LIMITED', retryAfter: 125 } }).error).toEqual({ kind: 'rateLimited', retryAfter: 125 });
        expect(finderError({ status: 429, code: 'RATE_LIMITED' })).toEqual({ kind: 'rateLimited', retryAfter: null });
        expect(finderError({ status: 429, code: 'AI_DAILY_CAP_REACHED' })).toEqual({ kind: 'dailyCap' });
        expect(finderError({ status: 400, code: 'INVALID_MESSAGE' })).toEqual({ kind: 'invalid' });
        expect(finderError({ status: 0, code: 'NETWORK_ERROR' })).toEqual({ kind: 'failed' });
        expect(finderError({ status: 500, code: 'INTERNAL_ERROR' })).toEqual({ kind: 'failed' });
    });

    it('ignores empty, too long and double submits, and late answers', () => {
        expect(run({ type: 'SUBMIT', message: '   ' })).toBe(initialFinderState);
        expect(run({ type: 'SUBMIT', message: 'x'.repeat(MAX_MESSAGE + 1) })).toBe(initialFinderState);
        const thinking = run({ type: 'SUBMIT', message: 'first' });
        expect(finderReducer(thinking, { type: 'SUBMIT', message: 'second' })).toBe(thinking);
        expect(finderReducer(initialFinderState, { type: 'SUCCESS', data: {} })).toBe(initialFinderState);
        expect(finderReducer(initialFinderState, { type: 'FAILURE', error: {} })).toBe(initialFinderState);
    });

    it('never turns a non-string reply into markup', () => {
        const done = run({ type: 'SUBMIT', message: 'a' }, { type: 'SUCCESS', data: { reply: { __html: '<b>x</b>' }, courses: 'nope' } });
        expect(done.result).toEqual({ reply: '', courses: [], paths: [], refused: false });
    });

    it('tells keywords (H1) from sentences (H2)', () => {
        expect(inputMode('')).toBe('empty');
        expect(inputMode('Excel')).toBe('keyword');
        expect(inputMode('Google Sheets')).toBe('keyword');
        expect(inputMode('อยากทำรายงานยอดขายด้วย Excel ให้เป็นภายใน 1 สัปดาห์')).toBe('sentence');
    });

    it('formats the wait time', () => {
        const s = landingStrings.finder;
        expect(waitText(45, s)).toBe('45 วินาที');
        expect(waitText(125, s)).toBe('3 นาที');
        expect(waitText(null, s)).toBe('สักครู่');
    });
});

// Assessment flow as a pure reducer (B8.1 → B8.2 → B8.2b → B8.3 → B8.4).
// Answers live only in this state (memory); nothing is written to storage.
//
// steps: intro → question → submitting → result | failed
// flags: quitOpen (B8.2b), saving / saved (B8.4)

export const initialState = Object.freeze({
    step: 'intro',
    index: 0,
    total: 0,
    answers: {},
    quitOpen: false,
    result: null,
    saved: false,
    saving: false,
    error: null,
});

function withoutAnswer(answers, questionId) {
    const next = { ...answers };
    delete next[questionId];
    return next;
}

export function assessmentReducer(state, action) {
    switch (action.type) {
        case 'START':
            return { ...initialState, step: 'question', total: Math.max(0, Number(action.total) || 0) };
        case 'SELECT':
            if (state.step !== 'question') return state;
            return { ...state, answers: { ...state.answers, [action.questionId]: action.optionId } };
        case 'NEXT':
            if (state.step !== 'question') return state;
            return state.index < state.total - 1 ? { ...state, index: state.index + 1 } : { ...state, step: 'submitting', error: null };
        case 'SKIP': {
            if (state.step !== 'question') return state;
            const answers = withoutAnswer(state.answers, action.questionId);
            return state.index < state.total - 1 ? { ...state, answers, index: state.index + 1 } : { ...state, answers, step: 'submitting', error: null };
        }
        case 'BACK':
            if (state.step !== 'question') return state;
            return { ...state, index: Math.max(0, state.index - 1) };
        case 'ASK_QUIT':
            return state.step === 'question' ? { ...state, quitOpen: true } : state;
        case 'CANCEL_QUIT':
            return { ...state, quitOpen: false };
        case 'QUIT':
            return { ...initialState };
        case 'SCORED':
            return { ...state, step: 'result', result: action.result, saved: Boolean(action.saved), saving: false, error: null };
        case 'FAILED':
            return { ...state, step: 'failed', error: action.error || null };
        case 'RETRY':
            return state.step === 'failed' ? { ...state, step: 'submitting', error: null } : state;
        case 'RESTART':
            return { ...initialState, step: 'question', total: state.total };
        case 'SAVE_START':
            return state.step === 'result' ? { ...state, saving: true } : state;
        case 'SAVED':
            return { ...state, saving: false, saved: true, result: action.result || state.result };
        case 'SAVE_FAILED':
            return { ...state, saving: false };
        default:
            return state;
    }
}

/** How many questions have an answer. */
export function answeredCount(state) {
    return Object.keys(state.answers).length;
}

/** Body for /score and /results: answered questions only, in question order. */
export function answersPayload(answers, questions) {
    return questions
        .filter((question) => answers[question.id] !== undefined)
        .map((question) => ({ questionId: question.id, optionId: answers[question.id] }));
}

/** API skillScores + the assessment's skills → rows the result view draws. */
export function skillRows(skillScores, skills) {
    const byId = new Map(skills.map((skill) => [Number(skill.id), skill]));
    return (skillScores || [])
        .map((score) => {
            const skill = byId.get(Number(score.skillId));
            if (!skill) return null;
            const percent = Math.max(0, Math.min(100, Math.round(Number(score.percent) || 0)));
            return { id: Number(skill.id), name: skill.name, percent, level: score.level, order: skill.sortOrder ?? 0 };
        })
        .filter(Boolean)
        .sort((x, y) => x.order - y.order || x.id - y.id);
}

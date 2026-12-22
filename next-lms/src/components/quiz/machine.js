// Quiz attempt flow as a pure reducer plus the helpers the views share.
// No React here, so every rule is unit-tested without rendering.
//
// phases: intro → taking → submitting → result
//                      ↘ submitError (auto-submit after time-up failed: retry only)
//
// Two server flows feed the same reducer:
// - attempt flow (phase4-question-bank.md §6): the server starts or resumes
//   an attempt, owns `expiresAt`, autosaves answers and grades on submit;
// - legacy flow (POST /api/quizzes {quizId, answers}) for servers without
//   the attempt routes: answers live in memory until the one submit.

const TEXT_LIMIT = 2000;

function positiveInt(value) {
    const num = Number(value);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function cleanText(value, limit = TEXT_LIMIT) {
    return typeof value === 'string' ? value.slice(0, limit) : value == null ? '' : String(value).slice(0, limit);
}

/**
 * One option from the API → { value, label }. Options come back two ways:
 * plain strings (admin-created quizzes; the server scores the index) or
 * { id, text } objects (seeded quizzes; the server's key holds the id).
 */
function sanitizeOption(option, index) {
    if (option && typeof option === 'object') {
        const label = cleanText(option.text ?? option.label ?? '', 500);
        const id = typeof option.id === 'string' || typeof option.id === 'number' ? option.id : index;
        return { value: id, label };
    }
    return { value: index, label: cleanText(option ?? '', 500) };
}

/**
 * GET /api/quizzes?id → the fields the quiz screens render. An explicit
 * allow-list: anything else in the payload (staff responses carry
 * `correctAnswer` per question) never reaches component state.
 */
export function sanitizeQuizDetail(body) {
    if (!body || typeof body !== 'object') return null;
    const id = positiveInt(body.id);
    if (!id) return null;
    // Never filtered or reordered: the server scores answers by question index.
    const questions = (Array.isArray(body.questions) ? body.questions : []).slice(0, 500).map((question) => ({
        id: positiveInt(question?.id) || 0,
        type: 'single_choice',
        text: cleanText(question?.question ?? question?.text ?? ''),
        options: (Array.isArray(question?.options) ? question.options : []).slice(0, 26).map(sanitizeOption),
    }));
    const attempts = (Array.isArray(body.attempts) ? body.attempts : [])
        .map((attempt) => ({
            // The attempt id opens its read-only report (GET /api/quizzes/attempts/:id).
            id: positiveInt(attempt?.id),
            attemptNo: positiveInt(attempt?.attemptNo) || 0,
            score: Number.isFinite(Number(attempt?.score)) ? Math.round(Number(attempt.score)) : null,
            passed: attempt?.passed === true,
            timedOut: attempt?.timedOut === true,
            submittedAt: typeof attempt?.submittedAt === 'string' ? attempt.submittedAt : null,
            startedAt: typeof attempt?.startedAt === 'string' ? attempt.startedAt : null,
        }))
        .sort((a, b) => a.attemptNo - b.attemptNo);
    const bank = body.source === 'bank';
    const timeLimit = Number(body.timeLimit);
    return {
        id,
        title: cleanText(body.title || '', 200),
        passingScore: Number.isFinite(Number(body.passingScore)) ? Math.round(Number(body.passingScore)) : 70,
        timeLimitMin: Number.isFinite(timeLimit) && timeLimit > 0 ? timeLimit : 0,
        maxAttempts: positiveInt(body.maxAttempts),
        // Bank quizzes hand out questions only through an attempt.
        source: bank ? 'bank' : 'legacy',
        questionCount: bank ? Math.max(0, Math.floor(Number(body.questionCount) || 0)) : questions.length,
        questions: bank ? [] : questions,
        attempts,
    };
}

/** GET /api/quizzes?courseId → [{ id, title, passingScore, timeLimitMin }]. */
export function sanitizeQuizList(body) {
    return (Array.isArray(body) ? body : [])
        .map((quiz) => ({
            id: positiveInt(quiz?.id),
            title: cleanText(quiz?.title || '', 200),
            passingScore: Number.isFinite(Number(quiz?.passingScore)) ? Math.round(Number(quiz.passingScore)) : 70,
            timeLimitMin: Number(quiz?.timeLimit) > 0 ? Number(quiz.timeLimit) : 0,
        }))
        .filter((quiz) => quiz.id);
}

/** Attempts left (null = unlimited). Only submitted attempts count. */
export function attemptsLeftFor(quiz) {
    if (!quiz) return 0;
    if (quiz.maxAttempts == null) return null;
    return Math.max(0, quiz.maxAttempts - quiz.attempts.filter((attempt) => attempt.submittedAt).length);
}

/** An open (started, unsubmitted) attempt the server will resume. */
export function hasOpenAttempt(quiz) {
    return Boolean(quiz?.attempts?.some((attempt) => !attempt.submittedAt && attempt.startedAt));
}

export function questionTotal(quiz) {
    return quiz ? quiz.questions.length || quiz.questionCount || 0 : 0;
}

/** Whether "เริ่มทำแบบทดสอบ" / "ทำต่อ" / "ทำอีกครั้ง" may be offered. */
export function canStart(quiz) {
    if (!quiz || questionTotal(quiz) === 0) return false;
    if (hasOpenAttempt(quiz)) return true;
    const left = attemptsLeftFor(quiz);
    return left === null || left > 0;
}

// ---- Attempt flow (POST /api/quizzes/:id/attempts, phase4-question-bank.md §6) ----

const ATTEMPT_TYPES = new Set(['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching']);
const idText = (item) => ({ value: String(item?.id ?? ''), label: cleanText(item?.text ?? '', 500) });

/** A learner value from the attempt's stored response. */
function valueFromResponse(type, response) {
    if (!response || typeof response !== 'object') return undefined;
    if (type === 'multiple_choice') return Array.isArray(response.optionIds) && response.optionIds.length ? response.optionIds.map(String) : undefined;
    if (type === 'fill_blank') return typeof response.text === 'string' && response.text ? response.text : undefined;
    if (type === 'matching') return response.pairs && typeof response.pairs === 'object' && Object.keys(response.pairs).length ? { ...response.pairs } : undefined;
    return response.optionId !== undefined && response.optionId !== null ? String(response.optionId) : undefined;
}

/**
 * An attempt from the API → { id, status, expiresAt, questions, answers, result, review }.
 * Allow-listed: before submit the API sends no key; after submit only the
 * per-question fields the review draws are read.
 */
export function normalizeAttempt(attempt) {
    const id = positiveInt(attempt?.id);
    if (!id) return null;
    const list = (Array.isArray(attempt.questions) ? attempt.questions : []).slice(0, 500).sort((a, b) => Number(a?.seq) - Number(b?.seq));
    const questions = list.map((question) => {
        const type = ATTEMPT_TYPES.has(question?.type) ? question.type : 'unsupported';
        return {
            id: positiveInt(question?.id) || 0,
            type,
            text: cleanText(question?.stem ?? ''),
            // Site paths only (the API rejects external media URLs too).
            mediaUrl: typeof question?.mediaUrl === 'string' && /^\/(?!\/)[^\s\\]*$/.test(question.mediaUrl) ? question.mediaUrl : null,
            options: Array.isArray(question?.options) ? question.options.slice(0, 26).map(idText) : [],
            matching: type === 'matching' && question?.matching
                ? { left: (question.matching.left || []).slice(0, 26).map(idText), right: (question.matching.right || []).slice(0, 26).map(idText) }
                : null,
        };
    });
    const answers = {};
    list.forEach((question, index) => {
        const value = valueFromResponse(question?.type, question?.response);
        if (value !== undefined) answers[index] = value;
    });
    const submitted = attempt.status === 'submitted';
    const review = submitted
        ? list.map((question) => ({
            isCorrect: typeof question?.isCorrect === 'boolean' ? question.isCorrect : null,
            correct: question?.correctAnswer ?? null,
            explanation: typeof question?.explanation === 'string' ? question.explanation.slice(0, 4000) : null,
        }))
        : null;
    return {
        id,
        status: submitted ? 'submitted' : 'in_progress',
        attemptNo: positiveInt(attempt.attemptNo),
        expiresAt: typeof attempt.expiresAt === 'string' ? attempt.expiresAt : null,
        questions,
        answers,
        result: submitted && attempt.result ? attempt.result : null,
        review,
    };
}

/** One answer value → the API `response`, or null when it is empty. */
export function responseFor(question, value) {
    if (value === undefined || value === null) return null;
    switch (question.type) {
        case 'multiple_choice':
            return Array.isArray(value) && value.length ? { optionIds: value.map(String) } : null;
        case 'fill_blank':
            return typeof value === 'string' && value.trim() ? { text: value.trim().slice(0, 500) } : null;
        case 'matching':
            return value && typeof value === 'object' && Object.keys(value).length ? { pairs: { ...value } } : null;
        default:
            return { optionId: String(value) };
    }
}

/** Body for PUT …/answers and POST …/submit: [{ questionId, response }], answered only. */
export function attemptAnswersPayload(questions, answers, indexes = null) {
    const out = [];
    (indexes || questions.map((_, i) => i)).forEach((index) => {
        const question = questions[index];
        if (!question || question.type === 'unsupported') return;
        const response = responseFor(question, answers[index]);
        if (response) out.push({ questionId: question.id, response });
    });
    return out.slice(0, 200);
}

/** Human text for one value of a question (review rows). */
export function describeValue(question, value) {
    if (value === undefined || value === null) return null;
    const label = (id, list = question.options) => list.find((option) => String(option.value) === String(id))?.label ?? String(id);
    if (question.type === 'multiple_choice') return (Array.isArray(value) ? value : []).map((id) => label(id)).join(', ') || null;
    if (question.type === 'fill_blank') return typeof value === 'string' ? value : null;
    if (question.type === 'matching') {
        const left = question.matching?.left || [];
        const right = question.matching?.right || [];
        return Object.entries(value || {}).map(([l, r]) => label(l, left) + ' → ' + label(r, right)).join(', ') || null;
    }
    return label(value);
}

/** API `correctAnswer` (same shapes as answerKey) → a value describeValue understands. */
function keyValue(question, correct) {
    if (!correct || typeof correct !== 'object') return correct ?? null;
    if (correct.optionId !== undefined && correct.optionId !== null) return String(correct.optionId);
    if (Array.isArray(correct.optionIds)) return correct.optionIds.map(String);
    if (Array.isArray(correct.correct)) return question.type === 'multiple_choice' ? correct.correct : correct.correct[0];
    if (Array.isArray(correct.accepted)) return correct.accepted.filter((x) => typeof x === 'string').join(' / ') || null;
    if (correct.pairs) return correct.pairs;
    return null;
}

/** Review rows from a submitted attempt (only when the quiz's reviewMode returned them). */
export function attemptReview(attempt, answers) {
    if (!attempt?.review || !attempt.review.some((row) => row.isCorrect !== null)) return [];
    return attempt.questions.map((question, index) => {
        const row = attempt.review[index] || {};
        const mine = answers?.[index];
        const answered = mine !== undefined;
        const key = row.correct !== null ? describeValue(question, keyValue(question, row.correct)) : null;
        return {
            index,
            text: question.text,
            yourAnswer: answered ? describeValue(question, mine) : null,
            keyAnswer: key,
            explanation: row.explanation || null,
            status: !answered ? 'blank' : row.isCorrect ? 'correct' : 'wrong',
        };
    });
}

/**
 * GET /api/quizzes/attempts/:id → what the read-only report draws, or null
 * when it must not be shown: another quiz's attempt, or one not submitted
 * yet (a result view is never an answer key during a live attempt). The
 * review rows are exactly what the server released for the quiz's review
 * mode; nothing is derived on this side.
 */
export function reportFromAttempt(data, quiz) {
    const raw = data?.attempt;
    if (!raw || !quiz || Number(raw.quizId) !== Number(quiz.id) || raw.status !== 'submitted') return null;
    const attempt = normalizeAttempt(raw);
    if (!attempt || !attempt.result) return null;
    const submittedAt = typeof raw.submittedAt === 'string' ? raw.submittedAt : null;
    const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : null;
    const graded = toResult({ attempt: attempt.result }, { total: attempt.questions.length, quiz });
    return {
        attemptNo: attempt.attemptNo,
        total: attempt.questions.length,
        answers: attempt.answers,
        result: {
            ...graded,
            attemptsUsed: attempt.attemptNo || graded.attemptsUsed,
            lateGraded: attempt.result.timedOut === true,
            reviewRows: attemptReview(attempt, attempt.answers),
            submittedAt,
            durationMs: submittedAt && startedAt ? Math.max(0, Date.parse(submittedAt) - Date.parse(startedAt)) : null,
        },
    };
}

export function bestScore(attempts = []) {
    const scores = attempts.map((attempt) => attempt.score).filter((score) => Number.isFinite(score));
    return scores.length ? Math.max(...scores) : null;
}

export const initialQuizState = Object.freeze({
    phase: 'intro',
    total: 0,
    index: 0,
    answers: {},
    flags: {},
    confirmOpen: false,
    startedAt: null,
    localStart: null,
    deadline: null,
    auto: false,
    result: null,
    submittedAnswers: null,
    error: null,
});

const clampIndex = (state, index) => Math.max(0, Math.min(state.total - 1, Number(index) || 0));

export function quizReducer(state, action) {
    switch (action.type) {
        case 'START':
            return {
                ...initialQuizState,
                phase: 'taking',
                answers: action.answers && typeof action.answers === 'object' ? { ...action.answers } : {},
                total: Math.max(0, Number(action.total) || 0),
                startedAt: action.startedAt || null,
                localStart: Number.isFinite(action.localStart) ? action.localStart : null,
                deadline: Number.isFinite(action.deadline) ? action.deadline : null,
            };
        case 'SELECT': {
            if (state.phase !== 'taking') return state;
            const index = clampIndex(state, action.index);
            const answers = { ...state.answers };
            const value = action.value;
            const empty = value === undefined || value === null || value === ''
                || (Array.isArray(value) && value.length === 0)
                || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);
            if (empty) delete answers[index];
            else answers[index] = value;
            return { ...state, answers };
        }
        case 'TOGGLE_FLAG': {
            if (state.phase !== 'taking') return state;
            const index = clampIndex(state, action.index);
            const flags = { ...state.flags };
            if (flags[index]) delete flags[index];
            else flags[index] = true;
            return { ...state, flags };
        }
        case 'GOTO':
            return state.phase === 'taking' ? { ...state, index: clampIndex(state, action.index) } : state;
        case 'NEXT':
            return state.phase === 'taking' ? { ...state, index: clampIndex(state, state.index + 1) } : state;
        case 'PREV':
            return state.phase === 'taking' ? { ...state, index: clampIndex(state, state.index - 1) } : state;
        case 'OPEN_CONFIRM':
            return state.phase === 'taking' ? { ...state, confirmOpen: true } : state;
        case 'CLOSE_CONFIRM':
            return { ...state, confirmOpen: false };
        case 'SUBMIT':
            // One submit at a time: a second click, a second tab of the timer or
            // the time-up auto-submit while a manual submit is in flight is ignored.
            if (state.phase !== 'taking') return state;
            return { ...state, phase: 'submitting', confirmOpen: false, auto: Boolean(action.auto), submittedAnswers: state.answers, error: null };
        case 'SUBMIT_FAILED':
            if (state.phase !== 'submitting') return state;
            // A manual submit returns to the questions (answers kept, time still
            // running). After time-up there is nothing to go back to: retry only.
            return state.auto
                ? { ...state, phase: 'submitError', error: action.error || null }
                : { ...state, phase: 'taking', error: action.error || null };
        case 'RETRY_SUBMIT':
            return state.phase === 'submitError' ? { ...state, phase: 'submitting', error: null } : state;
        case 'RESULT':
            if (state.phase !== 'submitting') return state;
            return { ...state, phase: 'result', result: action.result, confirmOpen: false, error: null };
        case 'BACK_TO_INTRO':
            return { ...initialQuizState };
        default:
            return state;
    }
}

/** Indexes (0-based) without an answer, in order. */
export function unansweredIndexes(state) {
    const out = [];
    for (let i = 0; i < state.total; i += 1) if (state.answers[i] === undefined) out.push(i);
    return out;
}

export function answeredCount(state) {
    return Object.keys(state.answers).filter((key) => Number(key) < state.total).length;
}

export function flaggedCount(state) {
    return Object.keys(state.flags).length;
}

/** Navigator cell look: current wins, then flagged, then answered. */
export function cellStatus(state, index) {
    const answered = state.answers[index] !== undefined;
    const flagged = Boolean(state.flags[index]);
    let look = answered ? 'answered' : 'none';
    if (flagged) look = 'flagged';
    if (index === state.index) look = 'current';
    return { answered, flagged, current: index === state.index, look };
}

/**
 * "ข้อ 7 (ทำเครื่องหมายไว้), 9, 10" items for the confirm dialog, 1-based.
 * Returns the labels; the caller joins them.
 */
export function unansweredLabels(state, flaggedSuffix) {
    return unansweredIndexes(state).map((index) => (state.flags[index] ? `${index + 1} (${flaggedSuffix})` : String(index + 1)));
}

/** Body for POST /api/quizzes: { [questionIndex]: optionValue }, answered only. */
export function answersPayload(answers, total) {
    const out = {};
    for (let i = 0; i < total; i += 1) if (answers[i] !== undefined) out[i] = answers[i];
    return out;
}

/** Remaining whole seconds, never negative. */
export function secondsLeft(deadline, now) {
    if (!Number.isFinite(deadline)) return null;
    return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** 754 → "12:34"; 3725 → "1:02:05". */
export function formatClock(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (value) => String(value).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Minutes left that are announced to screen readers (polite, not every second). */
export const ANNOUNCE_AT_MINUTES = [10, 5, 1];

/**
 * The announcement due when the clock moves from `prevSeconds` to
 * `seconds`, or null. Only threshold crossings speak.
 */
export function announcementFor(prevSeconds, seconds) {
    if (!Number.isFinite(seconds) || !Number.isFinite(prevSeconds) || seconds >= prevSeconds) return null;
    for (const minutes of ANNOUNCE_AT_MINUTES) {
        const mark = minutes * 60;
        if (prevSeconds > mark && seconds <= mark) return { minutes };
    }
    return null;
}

/**
 * The submit response → what the result screen draws.
 *   ok:      { attempt: { score, passed, total, correct, attemptsUsed, attemptsLeft, certificate } }
 *   timeout: 409 { code: TIME_LIMIT_EXCEEDED, attempt: { timedOut, attemptsUsed, attemptsLeft } }
 * `answerKey` is read only if the API ever returns one after submit
 * (index → correct option value); today it does not, so no review renders.
 */
export function toResult(data, { total, quiz } = {}) {
    const attempt = data?.attempt || {};
    const score = Number.isFinite(Number(attempt.score)) ? Math.round(Number(attempt.score)) : null;
    const used = positiveInt(attempt.attemptsUsed) || (quiz ? quiz.attempts.length + 1 : 1);
    let left = attempt.attemptsLeft === null || attempt.attemptsLeft === undefined ? null : Math.max(0, Number(attempt.attemptsLeft) || 0);
    if (left === null && quiz?.maxAttempts) left = Math.max(0, quiz.maxAttempts - used);
    const answerKey = data?.answerKey && typeof data.answerKey === 'object' && !Array.isArray(data.answerKey) ? data.answerKey : null;
    return {
        serverTimedOut: data?.code === 'TIME_LIMIT_EXCEEDED' || data?.error?.code === 'TIME_LIMIT_EXCEEDED',
        score,
        passed: attempt.passed === true,
        correct: Number.isFinite(Number(attempt.correct)) ? Number(attempt.correct) : null,
        total: Number.isFinite(Number(attempt.total)) ? Number(attempt.total) : total ?? null,
        attemptsUsed: used,
        attemptsLeft: left,
        // The quiz summary may not carry the limit (bank exams); used + left gives it.
        maxAttempts: quiz?.maxAttempts ?? (left !== null ? used + left : null),
        certificateStatus: typeof attempt.certificate?.status === 'string' ? attempt.certificate.status : null,
        answerKey,
    };
}

/**
 * Per-question review rows, or [] when the API sent no key. Labels come
 * from the sanitized options; nothing is shown before submit because this is
 * only called with a result.
 */
export function buildReview(questions, answers, answerKey) {
    if (!answerKey) return [];
    return questions.map((question, index) => {
        const mine = answers?.[index];
        const keyValue = answerKey[index] ?? answerKey[String(index)];
        const labelOf = (value) => question.options.find((option) => String(option.value) === String(value))?.label ?? null;
        const answered = mine !== undefined;
        const correct = answered && keyValue !== undefined && String(mine) === String(keyValue);
        return {
            index,
            text: question.text,
            yourAnswer: answered ? labelOf(mine) : null,
            keyAnswer: keyValue !== undefined ? labelOf(keyValue) : null,
            status: !answered ? 'blank' : correct ? 'correct' : 'wrong',
        };
    });
}

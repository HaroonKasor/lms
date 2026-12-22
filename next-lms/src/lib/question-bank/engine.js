// Pure exam engine: seeded RNG, draw, snapshot, learner view and grading.
// No database access here, so every rule is unit-testable with a fixed seed.
import { qbError } from './errors';
import { normalizeLegacyChoices } from '@/lib/design-gaps/quiz';

export const TRUE_FALSE_OPTIONS = [{ id: 'true', text: 'ถูก' }, { id: 'false', text: 'ผิด' }];

/** mulberry32: small, fast, deterministic for a 32-bit seed. */
export function createRng(seed) {
    let state = (Number(seed) >>> 0) || 0x9e3779b9;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Fisher–Yates on a copy. */
export function shuffle(list, rng) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * Pick the questions of one attempt.
 * fixed: questions (in order); rules: [{ count, candidates: [questions], label }].
 * A question is { id, exclusionGroup? }. Throws INSUFFICIENT_QUESTIONS.
 */
export function drawQuestions({ fixed = [], rules = [], rng, shuffleQuestions = false }) {
    const picked = [];
    const ids = new Set();
    const groups = new Set();
    const take = (question) => {
        picked.push(question);
        ids.add(String(question.id));
        if (question.exclusionGroup) groups.add(question.exclusionGroup);
    };
    for (const question of fixed) {
        if (!ids.has(String(question.id))) take(question);
    }
    rules.forEach((rule, index) => {
        let taken = 0;
        for (const question of shuffle(rule.candidates || [], rng)) {
            if (taken >= rule.count) break;
            if (ids.has(String(question.id))) continue;
            if (question.exclusionGroup && groups.has(question.exclusionGroup)) continue;
            take(question);
            taken += 1;
        }
        if (taken < rule.count) {
            const error = qbError('INSUFFICIENT_QUESTIONS', `เงื่อนไขสุ่มข้อที่ ${index + 1} มีข้อสอบพอใช้ได้ ${taken} จาก ${rule.count} ข้อ`, 'rules', 409);
            error.ruleIndex = index;
            throw error;
        }
    });
    return shuffleQuestions ? shuffle(picked, rng) : picked;
}

/** An opaque, unguessable option id (CSPRNG, not the seeded draw RNG). */
export function opaqueOptionId() {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return `m${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Security review M3: bank ids pair `lN` with `rN`, so the learner-facing
 * right-hand ids would give the key away. Each attempt's snapshot gets its own
 * opaque right-hand ids, and its answer key is rewritten to them; grading
 * reads only the snapshot, so older attempts (original ids) keep working.
 */
function aliasMatchingRight(right, answerKey, newId) {
    const alias = new Map();
    const used = new Set();
    for (const item of right) {
        let id = newId();
        while (used.has(id)) id = newId();
        used.add(id);
        alias.set(String(item.id), id);
    }
    const pairs = Object.fromEntries(Object.entries(answerKey?.pairs || {}).map(([leftId, rightId]) => [leftId, alias.get(String(rightId)) ?? null]));
    return { right: right.map((item) => ({ ...item, id: alias.get(String(item.id)) })), answerKey: { ...(answerKey || {}), pairs } };
}

/**
 * The attempt's frozen copy of one question. Option order is decided here
 * (and only here): choice options when shuffleOptions, matching right side
 * always (with per-attempt opaque ids, see aliasMatchingRight).
 */
export function snapshotQuestion(question, { rng, shuffleOptions = false, newId = opaqueOptionId } = {}) {
    let options = question.options ?? null;
    let answerKey = question.answerKey;
    if ((question.type === 'single_choice' || question.type === 'multiple_choice') && shuffleOptions && Array.isArray(options)) {
        options = shuffle(options, rng);
    }
    if (question.type === 'matching' && options) {
        const aliased = aliasMatchingRight(shuffle(options.right || [], rng), answerKey, newId);
        options = { left: shuffleOptions ? shuffle(options.left, rng) : options.left, right: aliased.right };
        answerKey = aliased.answerKey;
    }
    return {
        type: question.type,
        stem: question.stem,
        mediaUrl: question.mediaUrl ?? null,
        options,
        answerKey,
        explanation: question.explanation ?? null,
        points: Number(question.points ?? 1),
    };
}

/** Legacy QuizQuestion row → bank-shaped question, or null when not auto-gradable (essay). */
export function legacyToBankShape(row) {
    const choices = Array.isArray(row.choicesJson) ? row.choicesJson : [];
    const correct = (Array.isArray(row.correct_answer_ids) ? row.correct_answer_ids : []).map(String);
    const base = { id: `legacy-${row.id}`, legacyQuestionId: row.id, stem: String(row.questionText || ''), points: 1, explanation: null, mediaUrl: null };
    // Letter ids ({id:'a'}) and index ids ("0") both map onto the same option
    // ids the learner sees, so the key always matches (3c bug 2026-11-14).
    const normalized = normalizeLegacyChoices(choices, correct);
    switch (row.question_type) {
        case 'single_choice':
            return { ...base, type: 'single_choice', options: normalized.options, answerKey: { correct: normalized.correct.slice(0, 1) } };
        case 'multiple_choice':
            return { ...base, type: 'multiple_choice', options: normalized.options, answerKey: { correct: normalized.correct } };
        case 'true_false': {
            const first = correct[0];
            const truthy = first === 'true' || first === '0' || first === 'ถูก';
            return { ...base, type: 'true_false', options: null, answerKey: { correct: [truthy ? 'true' : 'false'] } };
        }
        case 'short_answer':
            return { ...base, type: 'fill_blank', options: null, answerKey: { accepted: correct.length ? correct : choices.map(String) } };
        default:
            return null;
    }
}

export function normaliseAnswerText(value) {
    return String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Validates a learner response shape for a snapshot type; returns the clean response or throws. */
export function cleanResponse(type, response, snapshot) {
    const bad = () => qbError('INVALID_ANSWERS', 'รูปแบบคำตอบไม่ถูกต้อง', 'answers');
    if (response === null) return null;
    if (!response || typeof response !== 'object' || Array.isArray(response)) throw bad();
    const optionIds = new Set(type === 'true_false' ? ['true', 'false'] : (Array.isArray(snapshot.options) ? snapshot.options.map((o) => o.id) : []));
    if (type === 'single_choice' || type === 'true_false') {
        if (typeof response.optionId !== 'string' || !optionIds.has(response.optionId)) throw bad();
        return { optionId: response.optionId };
    }
    if (type === 'multiple_choice') {
        const list = response.optionIds;
        if (!Array.isArray(list) || list.length > optionIds.size || list.some((id) => typeof id !== 'string' || !optionIds.has(id)) || new Set(list).size !== list.length) throw bad();
        return { optionIds: [...list] };
    }
    if (type === 'fill_blank') {
        if (typeof response.text !== 'string' || response.text.length > 500) throw bad();
        return { text: response.text };
    }
    if (type === 'matching') {
        const pairs = response.pairs;
        if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)) throw bad();
        const left = new Set((snapshot.options?.left || []).map((item) => item.id));
        const right = new Set((snapshot.options?.right || []).map((item) => item.id));
        const out = {};
        for (const [key, value] of Object.entries(pairs)) {
            if (!left.has(key) || typeof value !== 'string' || !right.has(value)) throw bad();
            out[key] = value;
        }
        return { pairs: out };
    }
    throw bad();
}

/** All-or-nothing grading of one snapshot question. */
export function gradeQuestion(snapshot, response) {
    const key = snapshot.answerKey || {};
    let correct = false;
    if (response) {
        if (snapshot.type === 'single_choice' || snapshot.type === 'true_false') {
            correct = Array.isArray(key.correct) && key.correct.length === 1 && response.optionId === key.correct[0];
        } else if (snapshot.type === 'multiple_choice') {
            const expected = new Set((key.correct || []).map(String));
            const given = new Set((response.optionIds || []).map(String));
            correct = expected.size > 0 && expected.size === given.size && [...expected].every((id) => given.has(id));
        } else if (snapshot.type === 'fill_blank') {
            const given = normaliseAnswerText(response.text);
            correct = given.length > 0 && (key.accepted || []).some((value) => normaliseAnswerText(value) === given);
        } else if (snapshot.type === 'matching') {
            const expected = key.pairs || {};
            const given = response.pairs || {};
            const keys = Object.keys(expected);
            correct = keys.length > 0 && keys.length === Object.keys(given).length && keys.every((leftId) => given[leftId] === expected[leftId]);
        }
    }
    const points = Number(snapshot.points ?? 1);
    return { isCorrect: correct, pointsAwarded: correct ? points : 0 };
}

/** Score % (2 decimals) from graded rows. */
export function scoreOf(rows) {
    const total = rows.reduce((sum, row) => sum + Number(row.points ?? 1), 0);
    const earned = rows.reduce((sum, row) => sum + Number(row.pointsAwarded ?? 0), 0);
    return {
        pointsTotal: Math.round(total * 100) / 100,
        pointsEarned: Math.round(earned * 100) / 100,
        correct: rows.filter((row) => row.isCorrect).length,
        total: rows.length,
        score: total > 0 ? Math.round((earned / total) * 10000) / 100 : 0,
    };
}

/** The correct answer in the learner-facing shape (review mode "answers"). */
export function correctAnswerOf(snapshot) {
    const key = snapshot.answerKey || {};
    if (snapshot.type === 'single_choice' || snapshot.type === 'true_false') return { optionId: key.correct?.[0] ?? null };
    if (snapshot.type === 'multiple_choice') return { optionIds: [...(key.correct || [])] };
    if (snapshot.type === 'fill_blank') return { accepted: [...(key.accepted || [])] };
    if (snapshot.type === 'matching') return { pairs: { ...(key.pairs || {}) } };
    return null;
}

/**
 * One attempt question as the learner may see it. Before submit: never the
 * key, correctness or explanation. After submit: isCorrect unless review is
 * "none"; correctAnswer + explanation only for review "answers".
 */
export function learnerQuestionView(row, { submitted = false, reviewMode = 'score' } = {}) {
    const view = {
        id: Number(row.id),
        seq: row.seq,
        type: row.type,
        stem: row.stem,
        mediaUrl: row.mediaUrl ?? null,
        points: Number(row.points ?? 1),
        response: row.response ?? null,
    };
    if (row.type === 'matching') {
        view.matching = {
            left: (row.options?.left || []).map(({ id, text }) => ({ id, text })),
            right: (row.options?.right || []).map(({ id, text }) => ({ id, text })),
        };
    } else if (row.type === 'true_false') {
        view.options = TRUE_FALSE_OPTIONS.map((option) => ({ ...option }));
    } else if (row.type === 'single_choice' || row.type === 'multiple_choice') {
        view.options = (row.options || []).map(({ id, text }) => ({ id, text }));
    }
    if (submitted && reviewMode !== 'none') {
        view.isCorrect = Boolean(row.isCorrect);
        view.pointsAwarded = Number(row.pointsAwarded ?? 0);
    }
    if (submitted && reviewMode === 'answers') {
        view.correctAnswer = correctAnswerOf(row);
        view.explanation = row.explanation ?? null;
    }
    return view;
}

/**
 * Item analysis over submitted attempts.
 * attempts: [{ score, questions: [{ key, stem, type, difficulty, isCorrect }] }]
 */
export function itemAnalysis(attempts) {
    const sorted = [...attempts].sort((a, b) => Number(b.score) - Number(a.score));
    const groupSize = Math.floor(sorted.length * 0.27);
    const upper = new Set(sorted.slice(0, groupSize));
    const lower = new Set(sorted.slice(sorted.length - groupSize));
    const byKey = new Map();
    for (const attempt of sorted) {
        for (const question of attempt.questions) {
            if (!byKey.has(question.key)) {
                byKey.set(question.key, { ...question.meta, responses: 0, correct: 0, upperN: 0, upperCorrect: 0, lowerN: 0, lowerCorrect: 0 });
            }
            const item = byKey.get(question.key);
            item.responses += 1;
            if (question.isCorrect) item.correct += 1;
            if (upper.has(attempt)) { item.upperN += 1; if (question.isCorrect) item.upperCorrect += 1; }
            if (lower.has(attempt)) { item.lowerN += 1; if (question.isCorrect) item.lowerCorrect += 1; }
        }
    }
    const round = (value) => Math.round(value * 1000) / 1000;
    const items = [...byKey.values()].map(({ correct, upperN, upperCorrect, lowerN, lowerCorrect, ...item }) => ({
        ...item,
        correctRate: item.responses ? round(correct / item.responses) : null,
        discrimination: sorted.length >= 10 && upperN > 0 && lowerN > 0 ? round(upperCorrect / upperN - lowerCorrect / lowerN) : null,
        lowSample: item.responses < 30,
    }));
    return { attempts: sorted.length, items };
}

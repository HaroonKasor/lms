// Pure helpers for the question-bank admin: question form ↔ API payload,
// validation mirroring the spec limits, rule maths and API errors in Thai.

import { q } from './strings';

export const TYPES = ['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const LETTERS = 'abcdefgh'.split('');
const EXCLUSION = /^[A-Za-z0-9_-]{1,64}$/;

export const letterOf = (id) => String(id).toUpperCase();
const nextFree = (used, pool) => pool.find((id) => !used.includes(id));

export function emptyQuestionForm(categoryId = '') {
    return {
        categoryId: categoryId ? String(categoryId) : '',
        type: 'single_choice',
        difficulty: 'medium',
        stem: '',
        mediaUrl: '',
        explanation: '',
        points: '1',
        tags: [],
        exclusionGroup: '',
        options: [
            { id: 'a', text: '' },
            { id: 'b', text: '' },
            { id: 'c', text: '' },
            { id: 'd', text: '' },
        ],
        correct: [],
        truth: 'true',
        accepted: '',
        pairs: [
            { left: { id: 'l1', text: '' }, right: { id: 'r1', text: '' } },
            { left: { id: 'l2', text: '' }, right: { id: 'r2', text: '' } },
        ],
        distractors: [],
    };
}

/** API question (with answerKey) → editable form. */
export function formFromQuestion(question) {
    const form = emptyQuestionForm(question.categoryId);
    form.type = TYPES.includes(question.type) ? question.type : 'single_choice';
    form.difficulty = DIFFICULTIES.includes(question.difficulty) ? question.difficulty : 'medium';
    form.stem = question.stem || '';
    form.mediaUrl = question.mediaUrl || '';
    form.explanation = question.explanation || '';
    form.points = String(question.points ?? 1);
    form.tags = Array.isArray(question.tags) ? question.tags : [];
    form.exclusionGroup = question.exclusionGroup || '';
    const key = question.answerKey || {};
    if (form.type === 'single_choice' || form.type === 'multiple_choice') {
        form.options = Array.isArray(question.options) ? question.options.map((o) => ({ id: String(o.id), text: String(o.text ?? '') })) : form.options;
        form.correct = Array.isArray(key.correct) ? key.correct.map(String) : [];
    } else if (form.type === 'true_false') {
        form.truth = Array.isArray(key.correct) && key.correct[0] === 'false' ? 'false' : 'true';
    } else if (form.type === 'fill_blank') {
        form.accepted = Array.isArray(key.accepted) ? key.accepted.join('\n') : '';
    } else if (form.type === 'matching') {
        const left = question.options?.left || [];
        const right = question.options?.right || [];
        const pairs = key.pairs || {};
        const used = new Set();
        form.pairs = left.map((l) => {
            const r = right.find((x) => x.id === pairs[l.id]) || { id: `r${l.id}`, text: '' };
            used.add(r.id);
            return { left: { id: String(l.id), text: String(l.text ?? '') }, right: { id: String(r.id), text: String(r.text ?? '') } };
        });
        form.distractors = right.filter((r) => !used.has(r.id)).map((r) => ({ id: String(r.id), text: String(r.text ?? '') }));
    }
    return form;
}

export const acceptedList = (text) =>
    Array.from(
        new Set(
            String(text || '')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
        ),
    );

/** Field → Thai error ({} when valid). Limits from the spec §3. */
export function validateQuestion(form) {
    const errors = {};
    if (!form.categoryId) errors.categoryId = q.err.category;
    const stem = form.stem.trim();
    if (!stem || stem.length > 4000) errors.stem = q.err.stem;
    if (form.mediaUrl.trim() && (!form.mediaUrl.trim().startsWith('/') || form.mediaUrl.trim().startsWith('//'))) errors.mediaUrl = q.err.mediaUrl;
    if (form.explanation.length > 4000) errors.explanation = q.err.explanation;
    const points = Number(form.points);
    if (!/^\d+(\.\d{1,2})?$/.test(String(form.points).trim()) || points < 0.5 || points > 100) errors.points = q.err.points;
    if (form.exclusionGroup.trim() && !EXCLUSION.test(form.exclusionGroup.trim())) errors.exclusionGroup = q.err.exclusionGroup;
    if (form.type === 'single_choice' || form.type === 'multiple_choice') {
        if (form.options.length < 2 || form.options.length > 8) errors.options = q.err.options;
        form.options.forEach((o) => {
            const text = o.text.trim();
            if (!text || text.length > 500) errors[`option.${o.id}`] = q.err.option;
        });
        const correct = form.correct.filter((id) => form.options.some((o) => o.id === id));
        if (form.type === 'single_choice' && correct.length !== 1) errors.correct = q.err.correctOne;
        if (form.type === 'multiple_choice' && correct.length < 1) errors.correct = q.err.correctMany;
    } else if (form.type === 'fill_blank') {
        const list = acceptedList(form.accepted);
        if (list.length < 1 || list.length > 10 || list.some((s) => s.length > 500)) errors.accepted = q.err.accepted;
    } else if (form.type === 'matching') {
        const bad = form.pairs.length < 2 || form.pairs.length > 8 || form.pairs.some((p) => !p.left.text.trim() || !p.right.text.trim() || p.left.text.length > 500 || p.right.text.length > 500);
        if (bad || form.distractors.some((d) => !d.text.trim() || d.text.length > 500)) errors.pairs = q.err.pairs;
    }
    return errors;
}

/** Form → POST / PATCH body. */
export function questionPayload(form) {
    const body = {
        categoryId: Number(form.categoryId),
        type: form.type,
        difficulty: form.difficulty,
        stem: form.stem.trim(),
        mediaUrl: form.mediaUrl.trim() || null,
        explanation: form.explanation.trim() || null,
        points: Number(form.points),
        tags: form.tags,
        exclusionGroup: form.exclusionGroup.trim() || null,
    };
    if (form.type === 'single_choice' || form.type === 'multiple_choice') {
        body.options = form.options.map((o) => ({ id: o.id, text: o.text.trim() }));
        body.answerKey = { correct: form.correct.filter((id) => form.options.some((o) => o.id === id)) };
    } else if (form.type === 'true_false') {
        body.options = null;
        body.answerKey = { correct: [form.truth] };
    } else if (form.type === 'fill_blank') {
        body.options = null;
        body.answerKey = { accepted: acceptedList(form.accepted) };
    } else {
        body.options = {
            left: form.pairs.map((p) => ({ id: p.left.id, text: p.left.text.trim() })),
            right: [...form.pairs.map((p) => ({ id: p.right.id, text: p.right.text.trim() })), ...form.distractors.map((d) => ({ id: d.id, text: d.text.trim() }))],
        };
        body.answerKey = { pairs: Object.fromEntries(form.pairs.map((p) => [p.left.id, p.right.id])) };
    }
    return body;
}

export function addOption(form) {
    const id = nextFree(
        form.options.map((o) => o.id),
        LETTERS,
    );
    return id ? { ...form, options: [...form.options, { id, text: '' }] } : form;
}
export function removeOption(form, id) {
    return { ...form, options: form.options.filter((o) => o.id !== id), correct: form.correct.filter((c) => c !== id) };
}
export function toggleCorrect(form, id) {
    if (form.type === 'single_choice') return { ...form, correct: [id] };
    return { ...form, correct: form.correct.includes(id) ? form.correct.filter((c) => c !== id) : [...form.correct, id] };
}
const nextId = (prefix, used) => {
    let n = 1;
    while (used.includes(`${prefix}${n}`)) n += 1;
    return `${prefix}${n}`;
};
export function addPair(form) {
    const lefts = form.pairs.map((p) => p.left.id);
    const rights = [...form.pairs.map((p) => p.right.id), ...form.distractors.map((d) => d.id)];
    return { ...form, pairs: [...form.pairs, { left: { id: nextId('l', lefts), text: '' }, right: { id: nextId('r', rights), text: '' } }] };
}
export function addDistractor(form) {
    const rights = [...form.pairs.map((p) => p.right.id), ...form.distractors.map((d) => d.id)];
    return { ...form, distractors: [...form.distractors, { id: nextId('r', rights), text: '' }] };
}

/** Coded API error → Thai: the API's own Thai message for coded errors, else a fallback. */
export function qbErrorText(res, fallback = q.failed) {
    if (res?.error?.code && res.error.message && !['INTERNAL_ERROR', 'UNAUTHORIZED', 'FORBIDDEN'].includes(res.error.code)) return res.error.message;
    if (res?.status === 0 || res?.status >= 500 || res?.status === 401 || res?.status === 403) return res.error?.message || fallback;
    return fallback;
}

/** API field ("options", "answerKey" …) → the form key that shows it. */
export function fieldOfApi(field, type) {
    const map = { categoryId: 'categoryId', stem: 'stem', mediaUrl: 'mediaUrl', explanation: 'explanation', points: 'points', exclusionGroup: 'exclusionGroup', tags: 'tags' };
    if (map[field]) return map[field];
    if (field === 'options' || field === 'answerKey') return type === 'fill_blank' ? 'accepted' : type === 'matching' ? 'pairs' : type === 'true_false' ? 'truth' : 'correct';
    return null;
}

// ---- Exam set builder -------------------------------------------------------

export const MAX_TOTAL = 200;

/** total + easy/medium/hard percentages → counts that add up to total (largest remainder). */
export function splitCounts(total, pct) {
    const parts = DIFFICULTIES.map((d) => ({ d, exact: (total * pct[d]) / 100 }));
    const floors = parts.map((p) => ({ ...p, n: Math.floor(p.exact) }));
    let left = total - floors.reduce((s, p) => s + p.n, 0);
    [...floors]
        .sort((a, b) => b.exact - b.n - (a.exact - a.n))
        .forEach((p) => {
            if (left > 0) {
                p.n += 1;
                left -= 1;
            }
        });
    return Object.fromEntries(floors.map((p) => [p.d, p.n]));
}

export function validateSet(form, { isNew }) {
    const errors = {};
    if (isNew) {
        if (!form.courseId) errors.courseId = q.setErr.course;
        if (!form.title.trim() || form.title.trim().length > 255) errors.title = q.setErr.title;
        const pass = Number(form.passingScore);
        if (!/^\d+(\.\d+)?$/.test(String(form.passingScore).trim()) || pass < 0 || pass > 100) errors.passingScore = q.setErr.passingScore;
        if (form.timeLimitMin !== '' && (!/^\d+$/.test(form.timeLimitMin) || Number(form.timeLimitMin) < 1 || Number(form.timeLimitMin) > 1440)) errors.timeLimitMin = q.setErr.timeLimit;
        if (form.maxAttempts !== '' && (!/^\d+$/.test(form.maxAttempts) || Number(form.maxAttempts) < 1 || Number(form.maxAttempts) > 100)) errors.maxAttempts = q.setErr.maxAttempts;
    }
    if (!form.rules.length && !form.fixed.length) errors.rules = q.setErr.rules;
    form.rules.forEach((rule, i) => {
        if (!rule.bankId) errors[`rule.${i}.bankId`] = q.setErr.ruleBank;
        if (!/^\d+$/.test(String(rule.count)) || Number(rule.count) < 1 || Number(rule.count) > 200) errors[`rule.${i}.count`] = q.setErr.ruleCount;
    });
    const total = form.fixed.length + form.rules.reduce((s, r) => s + (Number(r.count) || 0), 0);
    if (total > MAX_TOTAL) errors.total = q.setErr.total;
    return errors;
}

export const rulesPayload = (form) => ({
    fixedQuestionIds: form.fixed.map((f) => Number(f.id)),
    rules: form.rules.map((r) => ({ bankId: Number(r.bankId), categoryId: r.categoryId ? Number(r.categoryId) : null, difficulty: r.difficulty || null, count: Number(r.count) })),
    shuffleQuestions: form.shuffleQuestions,
    shuffleOptions: form.shuffleOptions,
    reviewMode: form.reviewMode,
});

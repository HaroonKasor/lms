// Pure builder / list helpers for the questionnaire admin (unit tested).
// Limits mirror docs/specs/phase3-questionnaire.md; the server checks again.

import { q } from './strings';

export const TYPES = ['SCALE', 'CHOICE', 'TEXT'];
export const LIMITS = { title: 200, sections: 20, sectionTitle: 200, questions: 50, text: 500, scaleLabel: 40, optionsMin: 2, optionsMax: 10, option: 200 };

let seq = 0;
/** Client-only key for list rendering; never sent. */
export const newKey = (prefix) => {
    seq += 1;
    return `${prefix}-${seq}`;
};

export function blankQuestion(type) {
    const base = { key: newKey('q'), id: null, type, text: '', required: true, scaleMinLabel: '', scaleMaxLabel: '', options: [] };
    if (type === 'SCALE') return { ...base, scaleMinLabel: q.minDefault, scaleMaxLabel: q.maxDefault };
    if (type === 'CHOICE') return { ...base, options: [{ key: newKey('o'), id: null, label: '' }, { key: newKey('o'), id: null, label: '' }] };
    return { ...base, required: false };
}

export const blankSection = () => ({ key: newKey('s'), id: null, title: '', questions: [] });

export function blankForm() {
    return { title: '', enabled: true, requiredForCertificate: false, sections: [{ ...blankSection(), questions: [blankQuestion('SCALE')] }] };
}

/** GET /api/admin/questionnaires/:id → builder state (ordered by `order`). */
export function formFromApi(api) {
    const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
    return {
        title: String(api?.title || ''),
        enabled: Boolean(api?.enabled),
        requiredForCertificate: Boolean(api?.requiredForCertificate),
        sections: [...(api?.sections || [])].sort(byOrder).map((section) => ({
            key: newKey('s'),
            id: section.id ?? null,
            title: String(section.title || ''),
            questions: [...(section.questions || [])].sort(byOrder).map((question) => ({
                key: newKey('q'),
                id: question.id ?? null,
                type: TYPES.includes(question.type) ? question.type : 'TEXT',
                text: String(question.text || ''),
                required: Boolean(question.required),
                scaleMinLabel: String(question.scaleMinLabel || ''),
                scaleMaxLabel: String(question.scaleMaxLabel || ''),
                options: [...(question.options || [])].sort(byOrder).map((option) => ({ key: newKey('o'), id: option.id ?? null, label: String(option.label || '') })),
            })),
        })),
    };
}

/** Builder state → POST / PUT body. Ids are kept for PUT (existing rows), dropped for POST. */
export function payloadFrom(form, { withIds }) {
    const id = (value) => (withIds && value != null ? { id: value } : {});
    return {
        title: form.title.trim(),
        enabled: Boolean(form.enabled),
        requiredForCertificate: Boolean(form.requiredForCertificate),
        sections: form.sections.map((section) => ({
            ...id(section.id),
            title: section.title.trim(),
            questions: section.questions.map((question) => {
                const base = { ...id(question.id), type: question.type, text: question.text.trim(), required: Boolean(question.required) };
                if (question.type === 'SCALE') return { ...base, scaleMinLabel: question.scaleMinLabel.trim(), scaleMaxLabel: question.scaleMaxLabel.trim() };
                if (question.type === 'CHOICE') return { ...base, options: question.options.map((option) => ({ ...id(option.id), label: option.label.trim() })) };
                return base;
            }),
        })),
    };
}

export const questionCount = (form) => form.sections.reduce((n, section) => n + section.questions.length, 0);

/**
 * Field errors keyed by `title`, `structure`, `s:<key>`, `q:<key>`,
 * `q:<key>:min`, `q:<key>:max`, `q:<key>:options`, `o:<key>`.
 */
export function validate(form) {
    const errors = {};
    const title = form.title.trim();
    if (!title || title.length > LIMITS.title) errors.title = q.errTitle;
    const total = questionCount(form);
    if (total === 0) errors.structure = q.errNoQuestions;
    else if (total > LIMITS.questions) errors.structure = q.errTooManyQuestions;
    if (form.sections.length > LIMITS.sections) errors.structure = q.errTooManySections;
    for (const section of form.sections) {
        if (section.title.trim().length > LIMITS.sectionTitle) errors[`s:${section.key}`] = q.errSectionTitle;
        for (const question of section.questions) {
            const text = question.text.trim();
            if (!text || text.length > LIMITS.text) errors[`q:${question.key}`] = q.errQuestionText;
            if (question.type === 'SCALE') {
                if (question.scaleMinLabel.trim().length > LIMITS.scaleLabel) errors[`q:${question.key}:min`] = q.errScaleLabel;
                if (question.scaleMaxLabel.trim().length > LIMITS.scaleLabel) errors[`q:${question.key}:max`] = q.errScaleLabel;
            }
            if (question.type === 'CHOICE') {
                if (question.options.length < LIMITS.optionsMin || question.options.length > LIMITS.optionsMax) errors[`q:${question.key}:options`] = q.errOptionsCount;
                for (const option of question.options) {
                    const label = option.label.trim();
                    if (!label || label.length > LIMITS.option) errors[`o:${option.key}`] = q.errOption;
                }
            }
        }
    }
    return errors;
}

// ── immutable edits ────────────────────────────────────────────────────

const swap = (list, i, j) => {
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
};

/**
 * Move a question up / down. At the edge of a section it crosses into the
 * neighbouring section (last of the previous / first of the next).
 */
export function moveQuestion(form, questionKey, dir) {
    const sections = form.sections.map((s) => ({ ...s, questions: [...s.questions] }));
    const si = sections.findIndex((s) => s.questions.some((x) => x.key === questionKey));
    if (si < 0) return form;
    const qi = sections[si].questions.findIndex((x) => x.key === questionKey);
    const target = qi + dir;
    if (target >= 0 && target < sections[si].questions.length) {
        sections[si].questions = swap(sections[si].questions, qi, target);
        return { ...form, sections };
    }
    const ni = si + dir;
    if (ni < 0 || ni >= sections.length) return form;
    const [item] = sections[si].questions.splice(qi, 1);
    if (dir < 0) sections[ni].questions.push(item);
    else sections[ni].questions.unshift(item);
    return { ...form, sections };
}

export function moveSection(form, sectionKey, dir) {
    const i = form.sections.findIndex((s) => s.key === sectionKey);
    return i < 0 ? form : { ...form, sections: swap(form.sections, i, i + dir) };
}

export function updateQuestion(form, questionKey, patch) {
    return {
        ...form,
        sections: form.sections.map((s) => ({ ...s, questions: s.questions.map((x) => (x.key === questionKey ? { ...x, ...patch } : x)) })),
    };
}

export function removeQuestion(form, questionKey) {
    return { ...form, sections: form.sections.map((s) => ({ ...s, questions: s.questions.filter((x) => x.key !== questionKey) })) };
}

/** Copy below the original, without ids (a new question on save). */
export function duplicateQuestion(form, questionKey) {
    return {
        ...form,
        sections: form.sections.map((s) => {
            const i = s.questions.findIndex((x) => x.key === questionKey);
            if (i < 0) return s;
            const source = s.questions[i];
            const copy = { ...source, key: newKey('q'), id: null, options: source.options.map((o) => ({ key: newKey('o'), id: null, label: o.label })) };
            const questions = [...s.questions];
            questions.splice(i + 1, 0, copy);
            return { ...s, questions };
        }),
    };
}

export function addQuestion(form, type, sectionKey) {
    const key = sectionKey || form.sections[form.sections.length - 1]?.key;
    const question = blankQuestion(type);
    if (!key) return { form: { ...form, sections: [{ ...blankSection(), questions: [question] }] }, question };
    return { form: { ...form, sections: form.sections.map((s) => (s.key === key ? { ...s, questions: [...s.questions, question] } : s)) }, question };
}

/** Numbering across sections: question key → 1-based number. */
export function numbering(form) {
    const map = new Map();
    let n = 0;
    for (const s of form.sections) for (const x of s.questions) map.set(x.key, (n += 1));
    return map;
}

/** Server field (e.g. "sections[0].questions[1].text") is not mapped back; summary only. */
export function answerShare(count, total) {
    return total > 0 ? Math.round((count / total) * 100) : 0;
}

/** SCALE counts {"1":n…"5":n} → rows 5→1 with share of the largest. */
export function scaleRows(counts) {
    const rows = [5, 4, 3, 2, 1].map((score) => ({ score, count: Number(counts?.[score] ?? counts?.[String(score)]) || 0 }));
    const total = rows.reduce((n, r) => n + r.count, 0);
    return { rows: rows.map((r) => ({ ...r, share: answerShare(r.count, total) })), total };
}

export function choiceRows(counts) {
    const rows = (Array.isArray(counts) ? counts : []).map((r) => ({ id: r.optionId, label: String(r.label || ''), count: Number(r.count) || 0 }));
    const total = rows.reduce((n, r) => n + r.count, 0);
    return { rows: rows.map((r) => ({ ...r, share: answerShare(r.count, total) })), total };
}

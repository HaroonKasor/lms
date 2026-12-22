// Editor model for lesson-package pages (pure, unit-tested).
//
// Figma P2 edits a page as blocks (heading, text, image, video, quiz). The API
// stores a page as Markdown + imageRefs + quiz questions, so blocks map as:
//   page title          → first line "# title"
//   text · heading      → "## text"
//   text · paragraph    → the text (single newlines kept)
//   text · list         → "- line" per line
//   image               → "![caption](/api/lesson-packages/<id>/images/<ref>)" + imageRefs
//   quiz                → a question on the page (the page type becomes "quiz")
// Video has no API (backend gap). Quiz blocks are stored apart from the
// Markdown, so after a reload they follow the text blocks.
//
// Question ids (Phase 6 gap 5): a quiz block keeps its question's id as
// `qid`. The page PATCH sends it back so the server updates that question in
// place and learners' first answers (keyed by question id) still count; a
// block without `qid` is a new question. A duplicated block is new.

import { decodeEntities, imageLine, segments, splitTitle } from '@/components/player/package/markdown';

export const LIMITS = { title: 255, pageTitle: 200, option: 500, question: 2000, feedback: 2000, options: 10 };
export const QUESTION_TYPES = ['single', 'multi', 'truefalse'];

let seq = 0;
export const newKey = (prefix = 'k') => {
    seq += 1;
    return `${prefix}${seq}`;
};

export function textBlock(style = 'paragraph', text = '') {
    return { key: newKey('b'), kind: 'text', style, text };
}
export function imageBlock(ref = null, caption = '') {
    return { key: newKey('b'), kind: 'image', ref, caption };
}
export function quizBlock(type = 'single', t = { trueLabel: 'ถูก', falseLabel: 'ผิด' }) {
    const options = type === 'truefalse' ? [t.trueLabel, t.falseLabel] : ['', ''];
    return { key: newKey('b'), kind: 'quiz', qid: null, type, question: '', options: options.map((text) => ({ key: newKey('o'), text })), correct: [], feedback: '' };
}
export function newPage(title) {
    return { key: newKey('p'), id: null, title, blocks: [] };
}

function textBlocksFrom(markdown) {
    const out = [];
    for (const chunk of String(markdown || '').split(/\n{2,}/)) {
        const lines = chunk.split('\n').filter((line) => line.trim() !== '');
        if (!lines.length) continue;
        const heading = /^#{2,3}\s+(.*)$/.exec(lines[0]);
        if (heading && lines.length === 1) out.push(textBlock('heading', heading[1].trim()));
        else if (lines.every((line) => /^\s*[-*]\s+/.test(line))) out.push(textBlock('list', lines.map((line) => line.replace(/^\s*[-*]\s+/, '')).join('\n')));
        else out.push(textBlock('paragraph', lines.join('\n')));
    }
    return out;
}

/** API page → editor page. */
export function pageFromApi(page, packageId) {
    const { title, body } = splitTitle(page?.markdown);
    const blocks = [];
    for (const part of segments(body, packageId)) {
        if (part.type === 'image') blocks.push(imageBlock(part.ref, part.caption));
        else blocks.push(...textBlocksFrom(part.text));
    }
    for (const q of Array.isArray(page?.questions) ? page.questions : []) {
        const options = (Array.isArray(q.options) ? q.options : []).map((text) => ({ key: newKey('o'), text: decodeEntities(text) }));
        const correctSet = new Set((Array.isArray(q.correctAnswers) ? q.correctAnswers : []).map(decodeEntities));
        const qid = Number(q.id);
        blocks.push({
            key: newKey('b'),
            kind: 'quiz',
            qid: Number.isSafeInteger(qid) && qid > 0 ? qid : null,
            type: QUESTION_TYPES.includes(q.type) ? q.type : 'single',
            question: decodeEntities(q.question),
            options,
            correct: options.filter((o) => correctSet.has(o.text)).map((o) => o.key),
            feedback: decodeEntities(q.feedback || ''),
        });
    }
    return { key: newKey('p'), id: Number(page?.id) || null, title: title || '', blocks };
}

const oneLine = (value) => String(value || '').replace(/[\r\n]+/g, ' ').trim();

function serializeBlock(block, packageId) {
    if (block.kind === 'text') {
        const text = String(block.text || '').replace(/\r\n?/g, '\n').trim();
        if (!text) return '';
        if (block.style === 'heading') return `## ${oneLine(text)}`;
        if (block.style === 'list') return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => `- ${line}`).join('\n');
        return text.replace(/\n{2,}/g, '\n');
    }
    if (block.kind === 'image' && block.ref) return imageLine(packageId, block.ref, block.caption);
    return '';
}

/** Editor page → API body { type, markdown, imageRefs, questions }. */
export function pageToApi(page, packageId) {
    const parts = [`# ${oneLine(page.title)}`];
    const imageRefs = [];
    const questions = [];
    for (const block of page.blocks) {
        if (block.kind === 'quiz') {
            const options = block.options.map((o) => String(o.text || '').trim());
            const correctKeys = new Set(block.correct);
            questions.push({
                ...(block.qid ? { id: block.qid } : {}),
                type: block.type,
                question: String(block.question || '').trim(),
                options,
                correctAnswers: block.options.filter((o) => correctKeys.has(o.key)).map((o) => String(o.text || '').trim()),
                feedback: String(block.feedback || '').trim(),
            });
            continue;
        }
        const text = serializeBlock(block, packageId);
        if (text) parts.push(text);
        if (block.kind === 'image' && block.ref && !imageRefs.includes(block.ref)) imageRefs.push(block.ref);
    }
    return { type: questions.length ? 'quiz' : 'content', markdown: parts.join('\n\n'), imageRefs, questions };
}

export const pageSignature = (page, packageId) => JSON.stringify(pageToApi(page, packageId));

/** The page's quiz block keys, in the order pageToApi sends their questions. */
export const quizKeys = (page) => page.blocks.filter((b) => b.kind === 'quiz').map((b) => b.key);

/**
 * Question ids the server returned (in body order) → { blockKey: id }. Only
 * when the counts match, so a stale answer never labels the wrong block.
 */
export function questionIdsByKey(keys, ids) {
    const list = Array.isArray(ids) ? ids.map(Number) : [];
    if (list.length !== keys.length || list.some((id) => !Number.isSafeInteger(id) || id <= 0)) return {};
    return Object.fromEntries(keys.map((key, i) => [key, list[i]]));
}

/** Page with its saved id and quiz-block question ids applied (by block key). */
export function applySavedIds(page, { id, qids = {} }) {
    const blocks = page.blocks.map((b) => (b.kind === 'quiz' && qids[b.key] ? { ...b, qid: qids[b.key] } : b));
    return { ...page, id: id ?? page.id, blocks };
}

/** Inline errors per page / block for the save (the server validates again). */
export function validatePages(pages, t) {
    const errors = {};
    for (const page of pages) {
        const title = oneLine(page.title);
        if (!title) errors[page.key] = t.pageNameRequired;
        else if (title.length > LIMITS.pageTitle) errors[page.key] = t.tooLong(LIMITS.pageTitle);
        for (const block of page.blocks) {
            if (block.kind !== 'quiz') continue;
            const texts = block.options.map((o) => String(o.text || '').trim());
            if (!String(block.question || '').trim()) errors[block.key] = t.questionRequired;
            else if (texts.length < 2 || texts.some((x) => !x) || new Set(texts).size !== texts.length) errors[block.key] = t.quizNeedsOptions;
            else if (!block.correct.length) errors[block.key] = t.quizNeedsCorrect;
            else if (block.type !== 'multi' && block.correct.length !== 1) errors[block.key] = t.quizOneCorrect;
        }
    }
    return errors;
}

/**
 * Publish checklist rows (Figma P3.1), grouped from the server's checks
 * (has_pages, page_<id>_content, page_<id>_quiz). Before the first publish
 * attempt the same rules run on the saved pages here.
 */
export function groupChecks(checks) {
    const list = Array.isArray(checks) ? checks : [];
    const group = (test) => {
        const rows = list.filter((c) => test(String(c.key || '')));
        return rows.length ? rows.every((c) => c.valid) : true;
    };
    return [
        { key: 'has_pages', valid: group((k) => k === 'has_pages') && list.some((c) => c.key === 'has_pages') },
        { key: 'content', valid: group((k) => /_content$/.test(k)) },
        { key: 'quiz', valid: group((k) => /_quiz$/.test(k)) },
    ];
}

export function localChecks(apiPages) {
    const pages = Array.isArray(apiPages) ? apiPages : [];
    const checks = [{ key: 'has_pages', valid: pages.length > 0 }];
    pages.forEach((page, i) => {
        if (page.type === 'content') checks.push({ key: `page_${i}_content`, valid: Boolean(String(page.markdown || '').trim()) });
        else checks.push({ key: `page_${i}_quiz`, valid: page.questions.length > 0 && page.questions.every((q) => q.correctAnswers.length > 0) });
    });
    return checks;
}

export function questionCount(pages) {
    return pages.reduce((sum, page) => sum + page.blocks.filter((b) => b.kind === 'quiz').length, 0);
}

export function moveItem(list, from, to) {
    if (to < 0 || to >= list.length || from === to) return list;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
}

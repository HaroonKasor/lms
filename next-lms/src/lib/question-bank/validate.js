// Pure validators for banks, categories and questions (phase4-question-bank.md §3).
import { qbError } from './errors';

export const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const STATUSES = ['active', 'archived'];
export const REVIEW_MODES = ['none', 'score', 'answers'];
export const CONTENT_FIELDS = ['type', 'stem', 'mediaUrl', 'options', 'answerKey', 'explanation', 'points'];

const OPTION_ID = /^[a-z0-9]{1,8}$/;
const EXCLUSION_GROUP = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_OPTIONS = 8;

function text(value, { field, code, min = 1, max, message }) {
    if (typeof value !== 'string') throw qbError(code, message, field);
    const trimmed = value.trim();
    if (trimmed.length < min || trimmed.length > max) throw qbError(code, message, field);
    return trimmed;
}

function optionalText(value, options) {
    if (value === undefined || value === null || value === '') return null;
    return text(value, { ...options, min: 1 });
}

export function validateBankInput(body, { partial = false } = {}) {
    const out = {};
    if (!partial || body.title !== undefined) {
        out.title = text(body.title, { field: 'title', code: 'INVALID_TITLE', max: 200, message: 'ชื่อคลังข้อสอบต้องมี 1–200 ตัวอักษร' });
    }
    if (body.description !== undefined) {
        out.description = optionalText(body.description, { field: 'description', code: 'INVALID_DESCRIPTION', max: 2000, message: 'คำอธิบายต้องไม่เกิน 2000 ตัวอักษร' });
    }
    if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) throw qbError('INVALID_STATUS', 'สถานะต้องเป็น active หรือ archived', 'status');
        out.status = body.status;
    }
    return out;
}

export function validateCategoryInput(body, { partial = false } = {}) {
    const out = {};
    if (!partial || body.name !== undefined) {
        out.name = text(body.name, { field: 'name', code: 'INVALID_NAME', max: 120, message: 'ชื่อหมวดต้องมี 1–120 ตัวอักษร' });
    }
    if (body.sortOrder !== undefined) {
        if (!Number.isInteger(body.sortOrder) || body.sortOrder < 0 || body.sortOrder > 9999) {
            throw qbError('INVALID_SORT_ORDER', 'ลำดับต้องเป็นจำนวนเต็ม 0–9999', 'sortOrder');
        }
        out.sortOrder = body.sortOrder;
    }
    return out;
}

function optionList(value, field, { min = 2 } = {}) {
    if (!Array.isArray(value) || value.length < min || value.length > MAX_OPTIONS) {
        throw qbError('INVALID_OPTIONS', `ตัวเลือกต้องมี ${min}–${MAX_OPTIONS} ข้อ`, field);
    }
    const ids = new Set();
    return value.map((option, index) => {
        if (!option || typeof option !== 'object' || Array.isArray(option)) throw qbError('INVALID_OPTIONS', 'ตัวเลือกไม่ถูกต้อง', `${field}.${index}`);
        const id = String(option.id ?? '');
        if (!OPTION_ID.test(id) || ids.has(id)) throw qbError('INVALID_OPTIONS', 'รหัสตัวเลือกต้องไม่ซ้ำกัน (a–z, 0–9)', `${field}.${index}.id`);
        ids.add(id);
        return { id, text: text(option.text, { field: `${field}.${index}.text`, code: 'INVALID_OPTIONS', max: 500, message: 'ข้อความตัวเลือกต้องมี 1–500 ตัวอักษร' }) };
    });
}

function idList(value, allowed, { min, max }) {
    if (!Array.isArray(value)) return null;
    const list = value.map(String);
    if (list.length < min || list.length > max || new Set(list).size !== list.length || list.some((id) => !allowed.has(id))) return null;
    return list;
}

/** options + answerKey for one type → normalised { options, answerKey }. */
export function validateTypePayload(type, options, answerKey) {
    const badKey = (message) => qbError('INVALID_ANSWER_KEY', message, 'answerKey');
    if (!answerKey || typeof answerKey !== 'object' || Array.isArray(answerKey)) throw badKey('เฉลยไม่ถูกต้อง');
    if (type === 'single_choice' || type === 'multiple_choice') {
        const list = optionList(options, 'options');
        const ids = new Set(list.map((option) => option.id));
        const correct = idList(answerKey.correct, ids, type === 'single_choice' ? { min: 1, max: 1 } : { min: 1, max: list.length });
        if (!correct) throw badKey(type === 'single_choice' ? 'ต้องเลือกคำตอบที่ถูกต้อง 1 ข้อ' : 'ต้องเลือกคำตอบที่ถูกต้องอย่างน้อย 1 ข้อ');
        return { options: list, answerKey: { correct } };
    }
    if (type === 'true_false') {
        const correct = idList(answerKey.correct, new Set(['true', 'false']), { min: 1, max: 1 });
        if (!correct) throw badKey('เฉลยต้องเป็น true หรือ false');
        return { options: null, answerKey: { correct } };
    }
    if (type === 'fill_blank') {
        const accepted = Array.isArray(answerKey.accepted) ? answerKey.accepted : null;
        if (!accepted || accepted.length < 1 || accepted.length > 10) throw badKey('คำตอบที่ยอมรับต้องมี 1–10 แบบ');
        const list = accepted.map((value, index) => text(value, { field: `answerKey.accepted.${index}`, code: 'INVALID_ANSWER_KEY', max: 200, message: 'คำตอบแต่ละแบบต้องมี 1–200 ตัวอักษร' }));
        return { options: null, answerKey: { accepted: [...new Set(list)] } };
    }
    if (type === 'matching') {
        if (!options || typeof options !== 'object' || Array.isArray(options)) throw qbError('INVALID_OPTIONS', 'การจับคู่ต้องมีฝั่งซ้ายและฝั่งขวา', 'options');
        const left = optionList(options.left, 'options.left');
        const right = optionList(options.right, 'options.right');
        if (right.length < left.length) throw qbError('INVALID_OPTIONS', 'ฝั่งขวาต้องมีอย่างน้อยเท่ากับฝั่งซ้าย', 'options.right');
        const pairs = answerKey.pairs;
        if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)) throw badKey('ต้องกำหนดคู่ที่ถูกต้อง');
        const rightIds = new Set(right.map((item) => item.id));
        const used = new Set();
        const normalised = {};
        for (const item of left) {
            const target = pairs[item.id];
            if (typeof target !== 'string' || !rightIds.has(target) || used.has(target)) throw badKey('ทุกข้อฝั่งซ้ายต้องจับคู่กับฝั่งขวาที่ไม่ซ้ำกัน');
            used.add(target);
            normalised[item.id] = target;
        }
        if (Object.keys(pairs).length !== left.length) throw badKey('คู่ที่กำหนดไม่ตรงกับฝั่งซ้าย');
        return { options: { left, right }, answerKey: { pairs: normalised } };
    }
    throw qbError('INVALID_TYPE', 'ประเภทคำถามไม่ถูกต้อง', 'type');
}

function tagsOf(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > 20) throw qbError('INVALID_TAGS', 'แท็กต้องไม่เกิน 20 แท็ก', 'tags');
    const tags = value.map((tag) => (typeof tag === 'string' ? tag.trim() : ''));
    if (tags.some((tag) => tag.length < 1 || tag.length > 40)) throw qbError('INVALID_TAGS', 'แท็กแต่ละอันต้องมี 1–40 ตัวอักษร', 'tags');
    return [...new Set(tags)];
}

function pointsOf(value) {
    if (value === undefined || value === null) return 1;
    const n = Number(value);
    // Strict JSON type: "1" is rejected (QA round 2 F17).
    if (typeof value !== 'number' || !Number.isFinite(n) || n < 0.5 || n > 100 || Math.round(n * 100) !== n * 100) {
        throw qbError('INVALID_POINTS', 'คะแนนต้องอยู่ระหว่าง 0.5–100 (ทศนิยม 2 ตำแหน่ง)', 'points');
    }
    return n;
}

function mediaUrlOf(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > 500 || !/^\/(?!\/)[^\s\\]*$/.test(value)) {
        throw qbError('INVALID_MEDIA_URL', 'ลิงก์สื่อต้องเป็นพาธภายในเว็บไซต์ที่ขึ้นต้นด้วย /', 'mediaUrl');
    }
    return value;
}

/**
 * Full question validation (create, or a patch merged over the stored row).
 * Returns the normalised data for Prisma (categoryId as given).
 */
export function validateQuestionInput(body) {
    if (!QUESTION_TYPES.includes(body.type)) throw qbError('INVALID_TYPE', 'ประเภทคำถามไม่ถูกต้อง', 'type');
    const difficulty = body.difficulty ?? 'medium';
    if (!DIFFICULTIES.includes(difficulty)) throw qbError('INVALID_DIFFICULTY', 'ระดับความยากต้องเป็น easy, medium หรือ hard', 'difficulty');
    const stem = text(body.stem, { field: 'stem', code: 'INVALID_STEM', max: 4000, message: 'โจทย์ต้องมี 1–4000 ตัวอักษร' });
    const { options, answerKey } = validateTypePayload(body.type, body.options, body.answerKey);
    const explanation = optionalText(body.explanation, { field: 'explanation', code: 'INVALID_EXPLANATION', max: 4000, message: 'คำอธิบายเฉลยต้องไม่เกิน 4000 ตัวอักษร' });
    let exclusionGroup = null;
    if (body.exclusionGroup !== undefined && body.exclusionGroup !== null && body.exclusionGroup !== '') {
        if (typeof body.exclusionGroup !== 'string' || !EXCLUSION_GROUP.test(body.exclusionGroup)) {
            throw qbError('INVALID_EXCLUSION_GROUP', 'กลุ่มห้ามซ้ำใช้ได้เฉพาะ A–Z a–z 0–9 _ - ไม่เกิน 64 ตัว', 'exclusionGroup');
        }
        exclusionGroup = body.exclusionGroup;
    }
    let status;
    if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) throw qbError('INVALID_STATUS', 'สถานะต้องเป็น active หรือ archived', 'status');
        status = body.status;
    }
    return {
        type: body.type,
        difficulty,
        stem,
        mediaUrl: mediaUrlOf(body.mediaUrl),
        options,
        answerKey,
        explanation,
        points: pointsOf(body.points),
        tags: tagsOf(body.tags),
        exclusionGroup,
        ...(status ? { status } : {}),
    };
}

/** True when the patch changes what a learner sees or how it is graded. */
export function isContentChange(before, after) {
    return CONTENT_FIELDS.some((field) => JSON.stringify(normalForCompare(before[field])) !== JSON.stringify(normalForCompare(after[field])));
}

function normalForCompare(value) {
    if (value === undefined) return null;
    if (value && typeof value === 'object' && typeof value.toNumber === 'function') return value.toNumber();
    if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) return Number(value);
    return value;
}

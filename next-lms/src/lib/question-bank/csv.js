// CSV import/export for a question bank (phase4-question-bank.md §5).
// Parsing and formula-safe writing reuse src/lib/user-import/csv.js.
import { parseCsvText, toCsv } from '@/lib/user-import/csv';
import { qbError } from './errors';
import { validateQuestionInput } from './validate';

export const MAX_IMPORT_BYTES = 1024 * 1024;
export const MAX_IMPORT_ROWS = 1000;
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const CSV_COLUMNS = ['category', 'type', 'difficulty', 'stem', ...LETTERS.map((letter) => `option_${letter}`), 'answer', 'explanation', 'points', 'tags', 'exclusion_group'];
const REQUIRED = ['category', 'type', 'stem', 'answer'];
const TRUE_WORDS = new Set(['true', 't', 'ถูก', 'จริง']);
const FALSE_WORDS = new Set(['false', 'f', 'ผิด', 'เท็จ']);

// Undo the export's formula guard (a ' before = + @ - tab CR) so files round-trip.
export function unescapeCell(value) {
    const text = String(value ?? '');
    return /^'[=+@\-\t\r]/.test(text) ? text.slice(1) : text;
}

function splitList(value) {
    return String(value ?? '').split('|').map((part) => part.trim()).filter(Boolean);
}

/** One CSV row (by header) → the question body for validateQuestionInput. */
export function rowToQuestionBody(cells) {
    const type = String(cells.type || '').trim().toLowerCase();
    const optionCells = LETTERS.map((letter) => String(cells[`option_${letter}`] ?? '').trim());
    const body = {
        type,
        difficulty: String(cells.difficulty || '').trim().toLowerCase() || 'medium',
        stem: cells.stem ?? '',
        explanation: cells.explanation ? cells.explanation : null,
        points: String(cells.points ?? '').trim() === '' ? 1 : Number(String(cells.points).trim()),
        tags: splitList(cells.tags),
        exclusionGroup: String(cells.exclusion_group ?? '').trim() || null,
    };
    const answer = String(cells.answer ?? '').trim();
    if (type === 'single_choice' || type === 'multiple_choice') {
        body.options = optionCells.map((text, index) => ({ id: LETTERS[index], text })).filter((option) => option.text);
        body.answerKey = { correct: splitList(answer).map((letter) => letter.toLowerCase()) };
    } else if (type === 'true_false') {
        const word = answer.toLowerCase();
        body.answerKey = { correct: TRUE_WORDS.has(word) ? ['true'] : FALSE_WORDS.has(word) ? ['false'] : [] };
    } else if (type === 'fill_blank') {
        body.answerKey = { accepted: splitList(answer) };
    } else if (type === 'matching') {
        const left = [];
        const right = [];
        const pairs = {};
        for (const cell of optionCells.filter(Boolean)) {
            const [leftText, rightText] = cell.split('=>').map((part) => (part ?? '').trim());
            if (cell.indexOf('=>') < 0) {
                body.options = 'invalid';
                break;
            }
            const rightId = `r${right.length + 1}`;
            right.push({ id: rightId, text: rightText });
            if (leftText) {
                const leftId = `l${left.length + 1}`;
                left.push({ id: leftId, text: leftText });
                pairs[leftId] = rightId;
            }
        }
        if (body.options !== 'invalid') body.options = { left, right };
        body.answerKey = { pairs };
    }
    return body;
}

/**
 * Parse + validate a CSV text. Never writes. Returns
 * { rows: [{ line, status, type, category, stem, data?, messages }], totals, newCategories }.
 */
export function analyseImport(text, existingCategoryNames = []) {
    let parsed;
    try {
        parsed = parseCsvText(text);
    } catch {
        throw qbError('INVALID_FILE', 'ไฟล์ CSV ไม่ถูกต้อง (มีเครื่องหมายคำพูดไม่ปิด)', 'file');
    }
    if (parsed.length === 0) throw qbError('EMPTY_FILE', 'ไฟล์ไม่มีข้อมูล', 'file');
    const header = parsed[0].values.map((cell) => cell.trim().toLowerCase());
    const missing = REQUIRED.filter((column) => !header.includes(column));
    if (missing.length) throw qbError('MISSING_COLUMNS', `ไม่พบคอลัมน์ที่จำเป็น: ${missing.join(', ')}`, 'file');
    const dataRows = parsed.slice(1);
    if (dataRows.length === 0) throw qbError('EMPTY_FILE', 'ไฟล์ไม่มีแถวข้อสอบ', 'file');
    if (dataRows.length > MAX_IMPORT_ROWS) throw qbError('TOO_MANY_ROWS', `นำเข้าได้ไม่เกิน ${MAX_IMPORT_ROWS} ข้อต่อไฟล์`, 'file');
    const known = new Set(existingCategoryNames.map((name) => name.trim()));
    const newCategories = new Set();
    const rows = dataRows.map(({ values, line }) => {
        const cells = Object.fromEntries(header.map((column, index) => [column, unescapeCell(values[index] ?? '')]));
        const category = String(cells.category || '').trim();
        const messages = [];
        let data = null;
        if (!category || category.length > 120) {
            messages.push({ code: 'INVALID_CATEGORY', message: 'ชื่อหมวดต้องมี 1–120 ตัวอักษร', field: 'category' });
        }
        try {
            data = validateQuestionInput(rowToQuestionBody(cells));
        } catch (error) {
            if (!error?.isQuestionBankError) throw error;
            messages.push({ code: error.code, message: error.message, field: error.field || null });
        }
        if (messages.length === 0 && !known.has(category)) newCategories.add(category);
        return {
            line,
            status: messages.length ? 'ERROR' : 'READY',
            type: String(cells.type || '').trim().toLowerCase(),
            category,
            stem: String(cells.stem || '').trim().slice(0, 120),
            data: messages.length ? null : data,
            messages,
        };
    });
    const errors = rows.filter((row) => row.status === 'ERROR').length;
    return {
        rows,
        newCategories: [...newCategories],
        totals: { rows: rows.length, valid: rows.length - errors, errors, newCategories: newCategories.size },
    };
}

/** Bank questions (with category name) → CSV text that analyseImport accepts. */
export function questionsToCsv(questions) {
    const lines = [CSV_COLUMNS];
    for (const question of questions) {
        const cells = Object.fromEntries(CSV_COLUMNS.map((column) => [column, '']));
        cells.category = question.categoryName;
        cells.type = question.type;
        cells.difficulty = question.difficulty;
        cells.stem = question.stem;
        cells.explanation = question.explanation || '';
        cells.points = String(Number(question.points));
        cells.tags = (Array.isArray(question.tags) ? question.tags : []).join('|');
        cells.exclusion_group = question.exclusionGroup || '';
        const key = question.answerKey || {};
        if (question.type === 'single_choice' || question.type === 'multiple_choice') {
            const options = Array.isArray(question.options) ? question.options.slice(0, LETTERS.length) : [];
            const letterOf = new Map(options.map((option, index) => [option.id, LETTERS[index]]));
            options.forEach((option, index) => { cells[`option_${LETTERS[index]}`] = option.text; });
            cells.answer = (key.correct || []).map((id) => (letterOf.get(id) || '').toUpperCase()).filter(Boolean).join('|');
        } else if (question.type === 'true_false') {
            cells.answer = key.correct?.[0] === 'true' ? 'true' : 'false';
        } else if (question.type === 'fill_blank') {
            cells.answer = (key.accepted || []).join('|');
        } else if (question.type === 'matching') {
            const left = question.options?.left || [];
            const right = question.options?.right || [];
            const rightText = new Map(right.map((item) => [item.id, item.text]));
            const usedRight = new Set();
            const cellsOut = left.map((item) => {
                const target = key.pairs?.[item.id];
                usedRight.add(target);
                return `${item.text} => ${rightText.get(target) || ''}`;
            });
            for (const item of right) if (!usedRight.has(item.id)) cellsOut.push(`=> ${item.text}`);
            cellsOut.slice(0, LETTERS.length).forEach((value, index) => { cells[`option_${LETTERS[index]}`] = value; });
        }
        lines.push(CSV_COLUMNS.map((column) => cells[column]));
    }
    return toCsv(lines);
}

/** The template: header + one example row per type (our own sample text). */
export function importTemplateCsv() {
    const row = (values) => CSV_COLUMNS.map((column) => values[column] ?? '');
    return toCsv([
        CSV_COLUMNS,
        row({ category: 'Excel พื้นฐาน', type: 'single_choice', difficulty: 'easy', stem: 'ฟังก์ชันใดใช้หาผลรวม', option_a: 'SUM', option_b: 'AVERAGE', option_c: 'COUNT', answer: 'A', points: '1' }),
        row({ category: 'Excel พื้นฐาน', type: 'multiple_choice', difficulty: 'medium', stem: 'ข้อใดเป็นฟังก์ชันค้นหา (เลือกได้หลายข้อ)', option_a: 'VLOOKUP', option_b: 'XLOOKUP', option_c: 'SUM', answer: 'A|B', points: '1' }),
        row({ category: 'ความปลอดภัย', type: 'true_false', difficulty: 'easy', stem: 'ควรแจ้งหัวหน้าทันทีเมื่อพบจุดเสี่ยง', answer: 'ถูก', points: '1' }),
        row({ category: 'Excel พื้นฐาน', type: 'fill_blank', difficulty: 'medium', stem: 'ปุ่มลัดบันทึกไฟล์คือ Ctrl + ___', answer: 'S|s', points: '1' }),
        row({ category: 'PDPA', type: 'matching', difficulty: 'hard', stem: 'จับคู่คำกับความหมาย', option_a: 'ผู้ควบคุมข้อมูล => ผู้ตัดสินใจเรื่องการใช้ข้อมูล', option_b: 'ผู้ประมวลผลข้อมูล => ผู้ทำตามคำสั่งของผู้ควบคุม', option_c: '=> หน่วยงานกำกับดูแล', points: '2' }),
    ]);
}

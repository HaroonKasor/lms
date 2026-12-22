// Demo question bank for local QA (phase4-question-bank.md). Imported by
// scripts/seed-demo.mjs and run inside its transaction; idempotent.
// All question text below is original sample content on generic topics.

const BANK_TITLE = 'คลังข้อสอบทักษะการทำงาน (สาธิต)';
const QUIZ_TITLE = 'แบบทดสอบวัดผลทักษะการทำงาน (สุ่มจากคลัง)';

const opts = (...texts) => texts.map((text, index) => ({ id: 'abcdefgh'[index], text }));
const sc = (stem, options, correct, difficulty = 'medium', extra = {}) => ({ type: 'single_choice', stem, options: opts(...options), answerKey: { correct: [correct] }, difficulty, ...extra });
const mc = (stem, options, correct, difficulty = 'medium') => ({ type: 'multiple_choice', stem, options: opts(...options), answerKey: { correct }, difficulty });
const tf = (stem, value, difficulty = 'easy') => ({ type: 'true_false', stem, options: null, answerKey: { correct: [value ? 'true' : 'false'] }, difficulty });
const fb = (stem, accepted, difficulty = 'medium') => ({ type: 'fill_blank', stem, options: null, answerKey: { accepted }, difficulty });
const mt = (stem, pairs, distractors = [], difficulty = 'hard') => {
    const left = pairs.map(([text], index) => ({ id: `l${index + 1}`, text }));
    const right = [...pairs.map(([, text], index) => ({ id: `r${index + 1}`, text })), ...distractors.map((text, index) => ({ id: `r${pairs.length + index + 1}`, text }))];
    return { type: 'matching', stem, options: { left, right }, answerKey: { pairs: Object.fromEntries(left.map((item, index) => [item.id, `r${index + 1}`])) }, difficulty, points: 2 };
};

export const QUESTION_BANK_SEED = {
    'Excel พื้นฐาน': [
        sc('ฟังก์ชันใดใช้รวมตัวเลขในช่วงเซลล์', ['SUM', 'COUNT', 'MAX', 'ROUND'], 'a', 'easy'),
        sc('ถ้าต้องการนับจำนวนเซลล์ที่มีตัวเลข ควรใช้ฟังก์ชันใด', ['COUNTA', 'COUNT', 'SUM', 'LEN'], 'b', 'easy'),
        sc('เครื่องหมาย $ ใน $A$1 มีผลอย่างไรเมื่อคัดลอกสูตร', ['ทำให้เป็นสกุลเงิน', 'ล็อกการอ้างอิงเซลล์ไม่ให้เลื่อน', 'ซ่อนค่าในเซลล์', 'ทำให้เป็นข้อความ'], 'b', 'medium', { exclusionGroup: 'excel-absolute' }),
        sc('การอ้างอิงแบบใดล็อกเฉพาะคอลัมน์', ['$A1', 'A$1', '$A$1', 'A1'], 'a', 'hard', { exclusionGroup: 'excel-absolute' }),
        mc('ข้อใดเป็นฟังก์ชันสำหรับค้นหาค่า (เลือกได้หลายข้อ)', ['VLOOKUP', 'XLOOKUP', 'SUMIF', 'INDEX'], ['a', 'b', 'd'], 'hard'),
        tf('Pivot Table ใช้สรุปข้อมูลจำนวนมากได้โดยไม่ต้องเขียนสูตร', true),
        tf('การจัดรูปแบบตามเงื่อนไขจะเปลี่ยนค่าที่อยู่ในเซลล์', false, 'medium'),
        fb('ปุ่มลัดสำหรับบันทึกไฟล์คือ Ctrl + ___', ['S']),
        fb('ฟังก์ชันที่หาค่าเฉลี่ยของตัวเลขชื่อว่า ___', ['AVERAGE'], 'easy'),
        mt('จับคู่ฟังก์ชันกับหน้าที่', [['MAX', 'หาค่าที่มากที่สุด'], ['MIN', 'หาค่าที่น้อยที่สุด'], ['TODAY', 'แสดงวันที่ปัจจุบัน']], ['นับจำนวนตัวอักษร']),
    ],
    'PDPA ในที่ทำงาน': [
        sc('ข้อมูลใดถือเป็นข้อมูลส่วนบุคคล', ['ชื่อและเบอร์โทรของพนักงาน', 'ยอดขายรวมของบริษัท', 'ราคาสินค้า', 'ชื่อแผนก'], 'a', 'easy'),
        sc('ก่อนเก็บข้อมูลส่วนบุคคล ควรทำสิ่งใดก่อน', ['แจ้งวัตถุประสงค์การเก็บข้อมูล', 'ส่งต่อให้ทีมอื่นทันที', 'เก็บไว้ให้นานที่สุด', 'โพสต์ในกลุ่มแชต'], 'a', 'medium'),
        sc('ถ้าส่งอีเมลที่มีข้อมูลลูกค้าผิดคน ควรทำอย่างไรเป็นอันดับแรก', ['เงียบไว้', 'แจ้งผู้รับผิดชอบด้านข้อมูลขององค์กรทันที', 'ลบอีเมลในกล่องส่งออก', 'ส่งซ้ำให้คนที่ถูกต้อง'], 'b', 'hard'),
        mc('ข้อใดเป็นสิทธิของเจ้าของข้อมูล (เลือกได้หลายข้อ)', ['ขอเข้าถึงข้อมูลของตน', 'ขอให้แก้ไขข้อมูลที่ผิด', 'ขอดูข้อมูลของผู้อื่น', 'ขอให้ลบข้อมูลในกรณีที่กำหนด'], ['a', 'b', 'd'], 'medium'),
        tf('เราสามารถใช้ข้อมูลส่วนบุคคลเกินวัตถุประสงค์ที่แจ้งไว้ได้เสมอ', false),
        tf('การล็อกหน้าจอเมื่อลุกจากโต๊ะช่วยป้องกันข้อมูลรั่วไหล', true),
        fb('ข้อมูลที่ระบุตัวบุคคลได้ เรียกว่าข้อมูล___', ['ส่วนบุคคล', 'ส่วนตัว'], 'easy'),
        fb('กฎหมายคุ้มครองข้อมูลส่วนบุคคลของไทยมีชื่อย่อว่า ___', ['PDPA']),
        mt('จับคู่บทบาทกับความหมาย', [['ผู้ควบคุมข้อมูล', 'ผู้ตัดสินใจเรื่องการใช้ข้อมูล'], ['ผู้ประมวลผลข้อมูล', 'ผู้ทำตามคำสั่งของผู้ควบคุม'], ['เจ้าของข้อมูล', 'บุคคลที่ข้อมูลนั้นระบุถึง']]),
        sc('การเก็บเอกสารที่มีข้อมูลลูกค้าควรทำอย่างไร', ['วางไว้บนโต๊ะส่วนกลาง', 'เก็บในที่ที่ล็อกได้และจำกัดผู้เข้าถึง', 'ถ่ายรูปเก็บในมือถือส่วนตัว', 'ทิ้งถังขยะทั่วไป'], 'b', 'easy'),
    ],
    'ความปลอดภัยในการทำงาน': [
        sc('เมื่อพบสายไฟชำรุดในที่ทำงาน ควรทำอย่างไร', ['ใช้ต่อไปอย่างระวัง', 'แจ้งผู้รับผิดชอบและหยุดใช้งาน', 'พันเทปเอง', 'ไม่ต้องทำอะไร'], 'b', 'easy'),
        sc('ถังดับเพลิงชนิดผงเคมีแห้งเหมาะกับไฟประเภทใด', ['ไฟจากไม้และกระดาษเท่านั้น', 'ไฟหลายประเภทรวมถึงไฟฟ้า', 'ไม่ควรใช้กับไฟใดเลย', 'ไฟจากน้ำมันเท่านั้น'], 'b', 'hard'),
        sc('ท่าทางที่ถูกต้องในการยกของหนักคือข้อใด', ['ก้มหลังยก', 'ย่อเข่าและให้หลังตรง', 'บิดตัวขณะยก', 'ยกเหนือศีรษะ'], 'b', 'medium'),
        mc('อุปกรณ์ใดเป็นอุปกรณ์ป้องกันส่วนบุคคล (เลือกได้หลายข้อ)', ['หมวกนิรภัย', 'แว่นตานิรภัย', 'โทรศัพท์มือถือ', 'ถุงมือกันบาด'], ['a', 'b', 'd'], 'medium'),
        tf('ควรใช้ลิฟต์ขณะเกิดเพลิงไหม้', false),
        tf('ทางหนีไฟต้องไม่มีสิ่งของกีดขวาง', true),
        fb('เบอร์โทรแจ้งเหตุเพลิงไหม้ในประเทศไทยคือ ___', ['199'], 'easy'),
        fb('การประเมินอันตรายก่อนเริ่มงานเรียกว่าการประเมิน___', ['ความเสี่ยง']),
        mt('จับคู่สีป้ายความปลอดภัยกับความหมาย', [['แดง', 'ห้าม'], ['เหลือง', 'ระวัง'], ['เขียว', 'ภาวะปลอดภัย']], ['เชิญชวน']),
        sc('เมื่อเกิดอุบัติเหตุเล็กน้อยในที่ทำงาน ควรทำสิ่งใด', ['ปิดบังไว้', 'รายงานตามขั้นตอนขององค์กร', 'ให้เพื่อนรับผิดแทน', 'รอให้มีคนถาม'], 'b', 'easy'),
    ],
};

async function one(connection, sql, values = []) {
    const rows = await connection.query(sql, values);
    return rows[0] || null;
}

/**
 * Bank (owned by the instructor) + 3 categories + 30 questions, and one
 * bank-backed quiz bound to the EXAM course round. Rules are only rewritten
 * while the quiz has no attempts (the API lock).
 */
export async function seedQuestionBank(connection, { organizationId, instructorId, examCourseId, examSectionId, examRoundId }) {
    let bank = await one(connection, 'SELECT id FROM question_banks WHERE organization_id = ? AND title = ? LIMIT 1', [organizationId, BANK_TITLE]);
    if (!bank) {
        const result = await connection.query(
            "INSERT INTO question_banks (organization_id, title, description, status, created_by, updated_at) VALUES (?, ?, ?, 'active', ?, NOW())",
            [organizationId, BANK_TITLE, 'คลังตัวอย่างสำหรับทดสอบระบบ: Excel, PDPA และความปลอดภัย', instructorId],
        );
        bank = { id: result.insertId };
    } else {
        await connection.query("UPDATE question_banks SET status = 'active', created_by = ?, updated_at = NOW() WHERE id = ?", [instructorId, bank.id]);
    }
    const bankId = bank.id;
    const categoryIds = {};
    let order = 1;
    let questionCount = 0;
    for (const [name, questions] of Object.entries(QUESTION_BANK_SEED)) {
        await connection.query(
            'INSERT INTO question_bank_categories (bank_id, name, sort_order, updated_at) VALUES (?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order)',
            [bankId, name, order],
        );
        order += 1;
        const category = await one(connection, 'SELECT id FROM question_bank_categories WHERE bank_id = ? AND name = ?', [bankId, name]);
        categoryIds[name] = category.id;
        for (const question of questions) {
            const values = [
                question.type, question.difficulty, question.options ? JSON.stringify(question.options) : null, JSON.stringify(question.answerKey),
                String(question.points ?? 1), question.exclusionGroup ?? null,
            ];
            const existing = await one(connection, 'SELECT id FROM bank_questions WHERE bank_id = ? AND stem = ? LIMIT 1', [bankId, question.stem]);
            if (existing) {
                await connection.query(
                    "UPDATE bank_questions SET category_id = ?, type = ?, difficulty = ?, options = ?, answer_key = ?, points = ?, exclusion_group = ?, status = 'active', updated_at = NOW() WHERE id = ?",
                    [category.id, ...values, existing.id],
                );
            } else {
                await connection.query(
                    "INSERT INTO bank_questions (bank_id, category_id, stem, type, difficulty, options, answer_key, points, exclusion_group, tags, status, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'active', ?, NOW())",
                    [bankId, category.id, question.stem, ...values, instructorId],
                );
            }
            questionCount += 1;
        }
    }

    let quiz = await one(connection, 'SELECT id FROM quizzes WHERE course_id = ? AND title = ? LIMIT 1', [examCourseId, QUIZ_TITLE]);
    if (!quiz) {
        const result = await connection.query(
            "INSERT INTO quizzes (course_id, section_id, title, passing_score, time_limit_min, max_attempts, status, shuffle_questions, shuffle_options, review_mode) VALUES (?, ?, ?, 60, 20, NULL, 'published', 1, 1, 'answers')",
            [examCourseId, examSectionId, QUIZ_TITLE],
        );
        quiz = { id: result.insertId };
    }
    const quizId = quiz.id;
    const attempts = await one(connection, 'SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ?', [quizId]);
    if (Number(attempts?.n || 0) === 0) {
        await connection.query('DELETE FROM quiz_fixed_questions WHERE quiz_id = ?', [quizId]);
        await connection.query('DELETE FROM quiz_draw_rules WHERE quiz_id = ?', [quizId]);
        const fixed = await one(connection, 'SELECT id FROM bank_questions WHERE bank_id = ? AND stem = ?', [bankId, QUESTION_BANK_SEED['ความปลอดภัยในการทำงาน'][0].stem]);
        await connection.query('INSERT INTO quiz_fixed_questions (quiz_id, bank_question_id, order_no) VALUES (?, ?, 1)', [quizId, fixed.id]);
        const rules = [
            [categoryIds['Excel พื้นฐาน'], null, 4],
            [categoryIds['PDPA ในที่ทำงาน'], 'easy', 2],
            [categoryIds['PDPA ในที่ทำงาน'], null, 2],
            [categoryIds['ความปลอดภัยในการทำงาน'], null, 2],
        ];
        for (const [index, [categoryId, difficulty, count]] of rules.entries()) {
            await connection.query(
                'INSERT INTO quiz_draw_rules (quiz_id, bank_id, category_id, difficulty, count, order_no) VALUES (?, ?, ?, ?, ?, ?)',
                [quizId, bankId, categoryId, difficulty, count, index + 1],
            );
        }
    }
    await connection.query(
        'UPDATE cohorts SET exam_config = ? WHERE id = ?',
        [JSON.stringify({ examSetId: Number(quizId), timeLimitMin: 20, warningTimeMin: 5, passMark: 60, attempts: 3, showAnswers: true, showFeedback: true, shuffleQuestions: true, shuffleAnswers: true }), examRoundId],
    );
    return { bankId: Number(bankId), quizId: Number(quizId), questionCount };
}

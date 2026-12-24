import mariadb from 'mariadb';

const apply = process.argv.includes('--apply');
const assessmentSlug = 'office-skills-assessment';
const sample = {
    title: 'วัดระดับทักษะสำนักงาน',
    description: 'แบบทดสอบสั้นเพื่อแนะนำเส้นทางการเรียนรู้ทักษะสำนักงาน',
    estimatedMinutes: 5,
    skills: [
        {
            name: 'Excel',
            questions: [
                ['ต้องการรวมยอดตัวเลขในช่วงเซลล์ ควรใช้ฟังก์ชันใด', ['COUNT', 'SUM', 'AVERAGE', 'IF']],
                ['การตรึงแถวหัวตารางขณะเลื่อนข้อมูลใช้คำสั่งใด', ['Freeze Panes', 'Sort', 'Filter', 'Merge Cells']],
                ['สูตรใดนับจำนวนเซลล์ที่มีข้อมูลตามเงื่อนไข', ['SUMIF', 'COUNTIF', 'VLOOKUP', 'ROUND']],
                ['หากต้องการสรุปข้อมูลจำนวนมากแบบลากวาง ควรใช้สิ่งใด', ['PivotTable', 'Text to Columns', 'Conditional Formatting', 'Find and Replace']],
            ],
        },
        {
            name: 'เอกสารและอีเมล',
            questions: [
                ['ก่อนส่งเอกสารสำคัญ ควรทำสิ่งใดเป็นอันดับแรก', ['ส่งทันที', 'ตรวจทานเนื้อหาและผู้รับ', 'พิมพ์หลายชุด', 'เปลี่ยนสีตัวอักษร']],
                ['ช่อง Bcc ในอีเมลใช้เพื่ออะไร', ['แนบไฟล์', 'ซ่อนรายชื่อผู้รับ', 'ตั้งหัวเรื่อง', 'ส่งต่ออีเมล']],
                ['การตั้งชื่อไฟล์ที่ดีควรมีลักษณะใด', ['ใช้ชื่อสั้นไม่สื่อความหมาย', 'มีวันที่และเนื้อหาที่ค้นหาได้', 'ใช้ช่องว่างจำนวนมาก', 'ตั้งชื่อซ้ำทุกไฟล์']],
                ['เมื่อได้รับอีเมลที่ต้องดำเนินการ ควรตอบอย่างไร', ['ไม่ตอบ', 'ยืนยันการรับและแจ้งกำหนดเวลา', 'ส่งต่อโดยไม่มีข้อความ', 'ลบอีเมล']],
            ],
        },
        {
            name: 'ความปลอดภัยข้อมูล',
            questions: [
                ['เมื่อได้รับลิงก์แปลกจากผู้ส่งไม่คุ้นเคย ควรทำอย่างไร', ['คลิกทันที', 'ตรวจสอบผู้ส่งก่อนเปิด', 'ส่งต่อให้ทุกคน', 'ตอบรหัสผ่าน']],
                ['รหัสผ่านที่ปลอดภัยควรเป็นแบบใด', ['ชื่อเล่น', 'ยาวและไม่ซ้ำกัน', '123456', 'วันเกิด']],
                ['ข้อมูลลูกค้าควรส่งผ่านช่องทางใด', ['ช่องทางที่องค์กรอนุมัติ', 'บัญชีส่วนตัว', 'กลุ่มสาธารณะ', 'ไม่ต้องเข้ารหัส']],
                ['หากสงสัยว่าอีเมลเป็นฟิชชิง ควรทำอย่างไร', ['กรอกข้อมูลตามคำขอ', 'รายงานทีมไอทีหรือความปลอดภัย', 'ลบหลักฐาน', 'ส่งรหัสผ่าน']],
            ],
        },
    ],
};

if (!apply) {
    console.log(`Dry run only. Would seed "${sample.title}" (${assessmentSlug}).`);
    console.log('No database connection was made. Re-run with --apply after a verified backup.');
    process.exit(0);
}

if (!process.env.DB_USER || !process.env.DB_PASSWORD) throw new Error('DB_USER and DB_PASSWORD are required.');
const pool = mariadb.createPool({
    host: String(process.env.DB_HOST || '127.0.0.1'),
    port: Number(process.env.DB_PORT || 3306),
    user: String(process.env.DB_USER),
    password: process.env.DB_PASSWORD,
    database: String(process.env.DB_NAME || 'lms_enterprise'),
    connectionLimit: 1,
});

async function upsertOne(connection, selectSql, selectValues, insertSql, insertValues, updateSql, updateValues) {
    const existing = await connection.query(selectSql, selectValues);
    if (existing.length > 0) {
        await connection.query(updateSql, [...updateValues, existing[0].id]);
        return Number(existing[0].id);
    }
    const result = await connection.query(insertSql, insertValues);
    return Number(result.insertId);
}

let connection;
try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const assessmentId = await upsertOne(
        connection,
        'SELECT id FROM assessments WHERE slug = ? LIMIT 1',
        [assessmentSlug],
        'INSERT INTO assessments (slug, title, description, status, estimated_minutes, updated_at) VALUES (?, ?, ?, ?, ?, NOW())',
        [assessmentSlug, sample.title, sample.description, 'PUBLISHED', sample.estimatedMinutes],
        'UPDATE assessments SET title = ?, description = ?, status = ?, estimated_minutes = ?, updated_at = NOW() WHERE id = ?',
        [sample.title, sample.description, 'PUBLISHED', sample.estimatedMinutes],
    );

    for (const [skillOrder, skillData] of sample.skills.entries()) {
        const skillId = await upsertOne(
            connection,
            'SELECT id FROM assessment_skills WHERE assessment_id = ? AND name = ? LIMIT 1',
            [assessmentId, skillData.name],
            'INSERT INTO assessment_skills (assessment_id, name, sort_order) VALUES (?, ?, ?)',
            [assessmentId, skillData.name, skillOrder],
            'UPDATE assessment_skills SET sort_order = ? WHERE id = ?',
            [skillOrder],
        );
        for (const [questionOrder, [text, choices]] of skillData.questions.entries()) {
            const questionId = await upsertOne(
                connection,
                'SELECT id FROM assessment_questions WHERE assessment_id = ? AND text = ? LIMIT 1',
                [assessmentId, text],
                'INSERT INTO assessment_questions (assessment_id, skill_id, text, type, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
                [assessmentId, skillId, text, 'SINGLE_CHOICE', questionOrder, true],
                'UPDATE assessment_questions SET skill_id = ?, sort_order = ?, is_active = ? WHERE id = ?',
                [skillId, questionOrder, true],
            );
            for (const [optionOrder, optionText] of choices.entries()) {
                await upsertOne(
                    connection,
                    'SELECT id FROM assessment_options WHERE question_id = ? AND text = ? LIMIT 1',
                    [questionId, optionText],
                    'INSERT INTO assessment_options (question_id, text, points, sort_order) VALUES (?, ?, ?, ?)',
                    [questionId, optionText, optionOrder === 1 ? 3 : 0, optionOrder],
                    'UPDATE assessment_options SET points = ?, sort_order = ? WHERE id = ?',
                    [optionOrder === 1 ? 3 : 0, optionOrder],
                );
            }
        }
        for (const [level, minPercent] of [['beginner', 0], ['intermediate', 40], ['advanced', 75]]) {
            const existing = await connection.query(
                'SELECT id FROM assessment_level_rules WHERE skill_id = ? AND level = ? LIMIT 1',
                [skillId, level],
            );
            if (existing.length > 0) {
                await connection.query('UPDATE assessment_level_rules SET min_percent = ? WHERE id = ?', [minPercent, existing[0].id]);
            } else {
                await connection.query(
                    'INSERT INTO assessment_level_rules (assessment_id, skill_id, level, min_percent) VALUES (?, ?, ?, ?)',
                    [assessmentId, skillId, level, minPercent],
                );
            }
        }
        const paths = await connection.query(
            "SELECT id FROM learning_paths WHERE status = 'published' AND title LIKE ? ORDER BY id LIMIT 1",
            [`%${skillData.name}%`],
        );
        const courses = await connection.query(
            "SELECT id FROM courses WHERE publish_status = 'published' AND visibility = 'public' AND title LIKE ? ORDER BY id LIMIT 3",
            [`%${skillData.name}%`],
        );
        const learningPathId = paths.length > 0 ? Number(paths[0].id) : null;
        const courseIds = courses.map((course) => Number(course.id));
        for (const level of ['beginner', 'intermediate', 'advanced']) {
            const existing = await connection.query(
                'SELECT id FROM assessment_recommendations WHERE skill_id = ? AND level = ? LIMIT 1',
                [skillId, level],
            );
            if (existing.length > 0) {
                await connection.query(
                    'UPDATE assessment_recommendations SET learning_path_id = ?, course_ids = ?, priority = ? WHERE id = ?',
                    [learningPathId, JSON.stringify(courseIds), 0, existing[0].id],
                );
            } else {
                await connection.query(
                    'INSERT INTO assessment_recommendations (assessment_id, skill_id, level, learning_path_id, course_ids, priority) VALUES (?, ?, ?, ?, ?, ?)',
                    [assessmentId, skillId, level, learningPathId, JSON.stringify(courseIds), 0],
                );
            }
        }
    }
    await connection.commit();
    console.log(`Seeded "${sample.title}" (ID ${assessmentId}) without duplicate rows.`);
} catch (error) {
    if (connection) await connection.rollback();
    throw error;
} finally {
    if (connection) connection.release();
    await pool.end();
}

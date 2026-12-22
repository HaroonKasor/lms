import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { hashPassword } from '../src/lib/password.js';
import { generateCertificateVerifyCode } from '../src/lib/certificates/verification-code.js';
import { seedQuestionBank } from './seed-question-bank.mjs';

const execFileAsync = promisify(execFile);
// Owner request (2026-11-14): every local demo account uses 12345678. The
// seed hashes it directly, so the register/reset policy (letters + digits)
// does not apply here and stays as strict as before. Local databases only:
// the guards below refuse production and non-local hosts. Every re-run
// rewrites the hash of every demo-* user (ON DUPLICATE KEY UPDATE).
const DEV_PASSWORD = '12345678';
const YOUTUBE_ID = 'M7lc1UVf-VE';
// Real length of that public video; used for both demo clips, and stored on the
// section assets so legacy section watch time can be credited against it
// (POST /api/learning/sections/:id/progress).
const YOUTUBE_DURATION_SEC = 1344;

dotenv.config({ path: '.env.local', quiet: true });

if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Refusing to seed while NODE_ENV=production.');
}

const databaseUrl = String(process.env.DATABASE_URL || '').trim();
if (!databaseUrl) throw new Error('DATABASE_URL is required in .env.local.');

let database;
try {
    database = new URL(databaseUrl);
} catch {
    throw new Error('DATABASE_URL is invalid.');
}

const host = database.hostname.toLowerCase();
if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('Refusing to seed a database outside localhost.');
}

const pool = mariadb.createPool({
    host: database.hostname,
    port: Number(database.port || 3306),
    user: decodeURIComponent(database.username),
    password: decodeURIComponent(database.password),
    database: decodeURIComponent(database.pathname.replace(/^\//, '')),
    connectionLimit: 1,
});

const dateAt = (daysFromToday) => new Date(Date.now() + (daysFromToday * 24 * 60 * 60 * 1000));
const asId = (row) => Number(row?.id || 0);

// Course covers are real image files under public/images/courses/ (supplied
// by the design team). The seed never writes image files; a missing file is
// logged and the cover stays NULL so the UI shows its designed fallback.
const COVER_FILE_BY_KEY = {
    open: 'google-sheets-team.jpg',
    approval: 'pdpa.jpg',
    full: 'workplace-safety.jpg',
    closed: 'excel-basics.jpg',
    learning: 'excel-pivot.jpg',
    future: 'google-sheets-team.jpg',
    expired: 'excel-pivot.jpg',
    completed: 'pdpa.jpg',
    exam: 'fire-evacuation.jpg',
    media: 'customer-calls.jpg',
};

async function coverUrlFor(key) {
    const file = COVER_FILE_BY_KEY[key];
    if (!file) return null;
    try {
        await fs.access(path.join(process.cwd(), 'public', 'images', 'courses', file));
        return `/images/courses/${file}`;
    } catch {
        console.warn(`Seed warning: cover image public/images/courses/${file} is missing; ${key} keeps no cover.`);
        return null;
    }
}

async function one(connection, sql, values = []) {
    const rows = await connection.query(sql, values);
    return rows[0] || null;
}

async function findId(connection, sql, values = []) {
    const row = await one(connection, sql, values);
    if (!row?.id) throw new Error('Expected seeded row was not found.');
    return asId(row);
}

async function upsertUser(connection, { username, email, role, firstName, lastName, bio = null, headline = null }) {
    const passwordHash = await hashPassword(DEV_PASSWORD);
    await connection.query(
        `INSERT INTO users (username, email, password_hash, status, email_verified, deleted_at)
         VALUES (?, ?, ?, 'active', 1, NULL)
         ON DUPLICATE KEY UPDATE email = VALUES(email), password_hash = VALUES(password_hash), status = 'active', email_verified = 1, deleted_at = NULL`,
        [username, email, passwordHash],
    );
    const userId = await findId(connection, 'SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    await connection.query(
        `INSERT INTO user_profiles (user_id, first_name, last_name, bio, headline)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name), bio = VALUES(bio), headline = VALUES(headline)`,
        [userId, firstName, lastName, bio, headline],
    );
    return { userId, role };
}

async function ensureRoleMembership(connection, organizationId, userId, role) {
    await connection.query(
        `INSERT INTO organization_users (organization_id, user_id, status)
         VALUES (?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'`,
        [organizationId, userId],
    );
    await connection.query(
        `INSERT INTO roles (organization_id, code, display_name)
         VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE display_name = VALUES(display_name)`,
        [organizationId, role, role === 'ADMIN' ? 'ผู้ดูแลระบบ' : role === 'INSTRUCTOR' ? 'ผู้สอน' : 'ผู้เรียน'],
    );
    const roleId = await findId(connection, 'SELECT id FROM roles WHERE organization_id = ? AND code = ? LIMIT 1', [organizationId, role]);
    await connection.query(
        `INSERT INTO user_roles (user_id, role_id, organization_id)
         VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE organization_id = VALUES(organization_id)`,
        [userId, roleId, organizationId],
    );
}

async function ensurePhase2Fixtures(connection, organizationId, accounts) {
    const fields = JSON.stringify({ recipient: { x: 0.5, y: 0.5 }, course: { x: 0.5, y: 0.65 }, date: { x: 0.3, y: 0.82 }, hours: { x: 0.5, y: 0.78 }, certificateNumber: { x: 0.08, y: 0.94 }, qr: { x: 0.89, y: 0.83, width: 0.1 }, signature: { x: 0.78, y: 0.84, width: 0.18 }, signerName: { x: 0.78, y: 0.91 }, signerTitle: { x: 0.78, y: 0.935 } });
    const defaultTemplate = await one(connection, 'SELECT id FROM certificate_templates WHERE is_default = 1 LIMIT 1');
    if (!defaultTemplate) await connection.query("INSERT INTO certificate_templates (name, background_url, signature_url, signer_name, signer_title, fields, version, is_default, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, NOW())", ['GoSkillUp default certificate', '/images/certificate-template-achievement.png', '/images/certificate-signature-skillup.png', 'GoSkillUp', 'Learning & Development', fields, accounts.admin.userId]);
    for (const account of [accounts.closed, accounts.trashed5, accounts.deleted31]) await connection.query('INSERT INTO user_notification_preferences (user_id, course_reminders, certificate_issued, new_course_announcements, updated_at) VALUES (?, 1, 1, 1, NOW()) ON DUPLICATE KEY UPDATE updated_at = NOW()', [account.userId]);
    // A closed account (self-close and admin close both store 'closed', QA round 4 R4-2).
    await connection.query("UPDATE users SET status = 'closed', deleted_at = NULL, purged_at = NULL WHERE id = ?", [accounts.closed.userId]);
    await connection.query("UPDATE users SET status = 'suspended', deleted_at = DATE_SUB(NOW(), INTERVAL 5 DAY), purged_at = NULL WHERE id = ?", [accounts.trashed5.userId]);
    await connection.query("UPDATE users SET status = 'suspended', deleted_at = DATE_SUB(NOW(), INTERVAL 31 DAY), purged_at = NULL WHERE id = ?", [accounts.deleted31.userId]);
    await connection.query("UPDATE users SET status = 'suspended', deleted_at = DATE_SUB(NOW(), INTERVAL 5 DAY) WHERE username IN ('qa-import-20261113-a', 'qa-import-20261113-b') AND purged_at IS NULL");
}

async function ensureCategory(connection, organizationId, { code, slug, name }) {
    await connection.query(
        `INSERT INTO categories (organization_id, code, slug, name, is_active)
         VALUES (?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE slug = VALUES(slug), name = VALUES(name), is_active = 1`,
        [organizationId, code, slug, name],
    );
    return findId(connection, 'SELECT id FROM categories WHERE organization_id = ? AND code = ? LIMIT 1', [organizationId, code]);
}

async function ensureCourse(connection, organizationId, instructorId, categoryId, spec, mediaCourseId = null) {
    await connection.query(
        `INSERT INTO courses (
            organization_id, category_id, course_code, title, description, outcome_line, learning_outcomes,
            language, estimated_minutes, level, publish_status, visibility, has_certificate, certificate_mode,
            created_by, requires_approval, authoring_type, media_course_id, authoring_status,
            authoring_visibility, authoring_approval, authoring_certificate, auto_approve_certificate,
            allow_certificate_print, cover_image_path
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'th', ?, 'beginner', 'published', 'public', ?, ?, ?, ?, ?, ?, 'active', 'public', ?, ?, ?, 1, ?)
        ON DUPLICATE KEY UPDATE
            category_id = VALUES(category_id), title = VALUES(title), description = VALUES(description),
            outcome_line = VALUES(outcome_line), learning_outcomes = VALUES(learning_outcomes),
            estimated_minutes = VALUES(estimated_minutes), publish_status = 'published', visibility = 'public',
            has_certificate = VALUES(has_certificate), certificate_mode = VALUES(certificate_mode),
            created_by = VALUES(created_by), requires_approval = VALUES(requires_approval),
            authoring_type = VALUES(authoring_type), media_course_id = VALUES(media_course_id),
            authoring_status = 'active', authoring_visibility = 'public', authoring_approval = VALUES(authoring_approval),
            authoring_certificate = VALUES(authoring_certificate), auto_approve_certificate = VALUES(auto_approve_certificate),
            allow_certificate_print = 1, cover_image_path = VALUES(cover_image_path)`,
        [
            organizationId, categoryId, spec.code, spec.title, spec.description, spec.outcome,
            JSON.stringify(['นำไปใช้กับงานจริงได้', 'ทบทวนแนวทางปฏิบัติที่ปลอดภัย']), spec.minutes,
            spec.certificate ? 1 : 0, spec.certificate ? 'auto' : 'none', instructorId,
            spec.approval ? 1 : 0, mediaCourseId ? 'MEDIA' : 'CLASSROOM', mediaCourseId,
            spec.approval ? 'admin' : 'auto', spec.certificate ? 'issue' : 'none', spec.certificate ? 1 : null, await coverUrlFor(spec.key),
        ],
    );
    const courseId = await findId(connection, 'SELECT id FROM courses WHERE organization_id = ? AND course_code = ? LIMIT 1', [organizationId, spec.code]);
    await connection.query(
        `INSERT INTO course_instructors (course_id, user_id, organization_id, is_primary)
         VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE is_primary = 1`,
        [courseId, instructorId, organizationId],
    );

    const assetTitle = `${spec.code} บทเรียนวิดีโอ`;
    const existingAsset = await one(connection, 'SELECT id FROM learning_assets WHERE organization_id = ? AND title = ? LIMIT 1', [organizationId, assetTitle]);
    if (existingAsset?.id) {
        await connection.query(
            'UPDATE learning_assets SET public_url = ?, metadata_json = ?, uploaded_by = ? WHERE id = ?',
            [`https://www.youtube.com/watch?v=${YOUTUBE_ID}`, JSON.stringify({ provider: 'youtube', youtubeId: YOUTUBE_ID, durationSec: YOUTUBE_DURATION_SEC }), instructorId, existingAsset.id],
        );
    } else {
        await connection.query(
            `INSERT INTO learning_assets (organization_id, asset_type, title, public_url, metadata_json, uploaded_by)
             VALUES (?, 'video', ?, ?, ?, ?)`,
            [organizationId, assetTitle, `https://www.youtube.com/watch?v=${YOUTUBE_ID}`, JSON.stringify({ provider: 'youtube', youtubeId: YOUTUBE_ID, durationSec: YOUTUBE_DURATION_SEC }), instructorId],
        );
    }
    const assetId = await findId(connection, 'SELECT id FROM learning_assets WHERE organization_id = ? AND title = ? LIMIT 1', [organizationId, assetTitle]);
    await connection.query(
        `INSERT INTO sections (course_id, asset_id, title, order_no, section_type, is_active, is_public, is_preview)
         VALUES (?, ?, ?, 1, 'lesson', 1, 1, 1)
         ON DUPLICATE KEY UPDATE asset_id = VALUES(asset_id), title = VALUES(title), is_active = 1, is_public = 1, is_preview = 1`,
        [courseId, assetId, `บทเรียน: ${spec.title}`],
    );
    const sectionId = await findId(connection, 'SELECT id FROM sections WHERE course_id = ? AND order_no = 1 LIMIT 1', [courseId]);
    return { courseId, sectionId };
}

async function ensureRound(connection, organizationId, courseId, spec) {
    await connection.query(
        `INSERT INTO cohorts (
            organization_id, course_id, code, name, detail, status, registration_start, registration_end,
            start_at, end_at, max_learners, authoring_status, authoring_visibility, authoring_approval,
            authoring_certificate, auto_approve_certificate, allow_certificate_print
        ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, 'active', 'public', ?, ?, ?, 1)
        ON DUPLICATE KEY UPDATE name = VALUES(name), detail = VALUES(detail), status = 'open',
            registration_start = VALUES(registration_start), registration_end = VALUES(registration_end),
            start_at = VALUES(start_at), end_at = VALUES(end_at), max_learners = VALUES(max_learners),
            authoring_status = 'active', authoring_visibility = 'public', authoring_approval = VALUES(authoring_approval),
            authoring_certificate = VALUES(authoring_certificate), auto_approve_certificate = VALUES(auto_approve_certificate),
            allow_certificate_print = 1`,
        [
            organizationId, courseId, spec.roundCode, `รุ่นสาธิต ${spec.title}`, `รอบเรียนสำหรับตรวจสอบสถานะ: ${spec.state}`,
            dateAt(spec.registrationStart), dateAt(spec.registrationEnd), dateAt(spec.learningStart), dateAt(spec.learningEnd),
            spec.maxLearners, spec.approval ? 'admin' : 'auto', spec.certificate ? 'issue' : 'none', spec.certificate ? 1 : null,
        ],
    );
    return findId(connection, 'SELECT id FROM cohorts WHERE course_id = ? AND code = ? LIMIT 1', [courseId, spec.roundCode]);
}

async function ensureEnrollment(connection, { organizationId, userId, courseId, cohortId, status, progress, start, end, completed = null }) {
    await connection.query(
        `INSERT INTO enrollments (
            user_id, course_id, cohort_id, organization_id, status, progress_percent, enrolled_at,
            started_at, completed_at, last_activity_at, learning_start_at, learning_end_at
        ) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?, NOW(), ?, ?)
        ON DUPLICATE KEY UPDATE cohort_id = VALUES(cohort_id), status = VALUES(status), progress_percent = VALUES(progress_percent),
            started_at = VALUES(started_at), completed_at = VALUES(completed_at), last_activity_at = NOW(),
            learning_start_at = VALUES(learning_start_at), learning_end_at = VALUES(learning_end_at)`,
        [userId, courseId, cohortId, organizationId, status, progress, start, completed, start, end],
    );
    return findId(connection, 'SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND organization_id = ? LIMIT 1', [userId, courseId, organizationId]);
}

async function ensureQuestionnaire(connection, organizationId, createdById, completedCourseId, learningCourseId, responders) {
    const title = 'แบบประเมินหลักสูตร Google Sheets เริ่มต้นใช้งาน';
    const existingQuestionnaire = await one(connection, 'SELECT id FROM questionnaires WHERE organization_id = ? AND title = ? LIMIT 1', [organizationId, title]);
    if (existingQuestionnaire?.id) {
        await connection.query('UPDATE questionnaires SET enabled = 1, required_for_certificate = 1, created_by = ?, deleted_at = NULL, updated_at = NOW() WHERE id = ?', [createdById, existingQuestionnaire.id]);
    } else {
        await connection.query('INSERT INTO questionnaires (organization_id, title, enabled, required_for_certificate, created_by, updated_at) VALUES (?, ?, 1, 1, ?, NOW())', [organizationId, title, createdById]);
    }
    const questionnaireId = await findId(connection, 'SELECT id FROM questionnaires WHERE organization_id = ? AND title = ? LIMIT 1', [organizationId, title]);
    await connection.query('UPDATE courses SET questionnaire_id = ? WHERE id IN (?, ?)', [questionnaireId, completedCourseId, learningCourseId]);
    const section = await one(connection, 'SELECT id FROM questionnaire_sections WHERE questionnaire_id = ? AND `order` = 1 LIMIT 1', [questionnaireId]);
    const sectionId = section?.id || (await connection.query('INSERT INTO questionnaire_sections (questionnaire_id, title, `order`) VALUES (?, ?, 1)', [questionnaireId, 'ประเมินคอร์ส'])).insertId;
    const questions = [
        ['SCALE', 'เนื้อหาเข้าใจง่าย', 1, 'น้อยที่สุด', 'มากที่สุด'],
        ['SCALE', 'ตัวอย่างและแบบฝึกหัดช่วยให้ทำงานได้จริง', 1, 'น้อยที่สุด', 'มากที่สุด'],
        ['SCALE', 'ผู้สอนอธิบายชัดเจน', 1, 'น้อยที่สุด', 'มากที่สุด'],
        ['CHOICE', 'คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่', 1, null, null],
        ['TEXT', 'สิ่งที่อยากให้ปรับปรุง', 0, null, null],
    ];
    const questionIds = [];
    for (const [index, [type, text, required, minLabel, maxLabel]] of questions.entries()) {
        const existingQuestion = await one(connection, 'SELECT id FROM questionnaire_questions WHERE section_id = ? AND `order` = ? LIMIT 1', [sectionId, index + 1]);
        if (existingQuestion?.id) {
            await connection.query('UPDATE questionnaire_questions SET type = ?, text = ?, required = ?, scale_min_label = ?, scale_max_label = ?, deleted_at = NULL WHERE id = ?', [type, text, required, minLabel, maxLabel, existingQuestion.id]);
        } else {
            await connection.query('INSERT INTO questionnaire_questions (section_id, type, text, required, `order`, scale_min_label, scale_max_label) VALUES (?, ?, ?, ?, ?, ?, ?)', [sectionId, type, text, required, index + 1, minLabel, maxLabel]);
        }
        const questionId = await findId(connection, 'SELECT id FROM questionnaire_questions WHERE section_id = ? AND `order` = ? LIMIT 1', [sectionId, index + 1]);
        questionIds.push(questionId);
    }
    const choices = ['แนะนำแน่นอน', 'อาจจะแนะนำ', 'ไม่แนะนำ'];
    for (const [index, label] of choices.entries()) {
        const existingOption = await one(connection, 'SELECT id FROM questionnaire_options WHERE question_id = ? AND `order` = ? LIMIT 1', [questionIds[3], index + 1]);
        if (existingOption?.id) await connection.query('UPDATE questionnaire_options SET label = ?, deleted_at = NULL WHERE id = ?', [label, existingOption.id]);
        else await connection.query('INSERT INTO questionnaire_options (question_id, label, `order`) VALUES (?, ?, ?)', [questionIds[3], label, index + 1]);
    }
    const optionId = await findId(connection, 'SELECT id FROM questionnaire_options WHERE question_id = ? AND `order` = 1 LIMIT 1', [questionIds[3]]);
    // Every learner seeded with an issued certificate on the gated course has
    // answered: an issued certificate whose holder never answered is held by
    // the PDF gate, which is not the "completed with certificate" state.
    for (const { userId: responseUserId, enrollmentId: responseEnrollmentId } of responders) {
    await connection.query(
        `INSERT INTO questionnaire_responses (questionnaire_id, course_id, user_id, enrollment_id)
         VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE submitted_at = submitted_at`,
        [questionnaireId, completedCourseId, responseUserId, responseEnrollmentId],
    );
    const responseId = await findId(connection, 'SELECT id FROM questionnaire_responses WHERE questionnaire_id = ? AND course_id = ? AND user_id = ?', [questionnaireId, completedCourseId, responseUserId]);
    const answerRows = [
        [questionIds[0], 5, null, null, 'เนื้อหาเข้าใจง่าย', 'SCALE'],
        [questionIds[1], 4, null, null, 'ตัวอย่างและแบบฝึกหัดช่วยให้ทำงานได้จริง', 'SCALE'],
        [questionIds[2], 5, null, null, 'ผู้สอนอธิบายชัดเจน', 'SCALE'],
        [questionIds[3], null, optionId, null, 'คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่', 'CHOICE'],
        [questionIds[4], null, null, 'เพิ่มโจทย์ฝึกหัด', 'สิ่งที่อยากให้ปรับปรุง', 'TEXT'],
    ];
    for (const [questionId, scaleValue, selectedOptionId, textValue, questionText, questionType] of answerRows) {
        await connection.query(
            `INSERT INTO questionnaire_answers (response_id, question_id, scale_value, option_id, text_value, question_text, question_type)
             VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE scale_value = VALUES(scale_value), option_id = VALUES(option_id), text_value = VALUES(text_value)`,
            [responseId, questionId, scaleValue, selectedOptionId, textValue, questionText, questionType],
        );
    }
    }
    return questionnaireId;
}

async function ensureCertificate(connection, { enrollmentId = null, learningPathId = null, userId, recipientName, issuedById }) {
    const existing = enrollmentId
        ? await one(connection, 'SELECT id FROM certificates WHERE enrollment_id = ? LIMIT 1', [enrollmentId])
        : await one(connection, 'SELECT id FROM certificates WHERE learning_path_id = ? AND enrollment_id IS NULL AND (user_id = ? OR (user_id IS NULL AND recipient_name = ?)) LIMIT 1', [learningPathId, userId, recipientName]);
    if (existing?.id) {
        await connection.query(
            'UPDATE certificates SET user_id = ?, recipient_name = ?, issued_by = ?, issued_at = NOW(), status = \'issued\' WHERE id = ?',
            [userId, recipientName, issuedById, existing.id],
        );
        return asId(existing);
    }
    const code = generateCertificateVerifyCode();
    await connection.query(
        `INSERT INTO certificates (enrollment_id, learning_path_id, user_id, verify_code, recipient_name, issued_by, issued_at, status)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), 'issued')`,
        [enrollmentId, learningPathId, userId, code, recipientName, issuedById],
    );
    return findId(connection, 'SELECT id FROM certificates WHERE verify_code = ? LIMIT 1', [code]);
}

async function ensureMedia(connection, instructorId) {
    await connection.query(
        `INSERT INTO media_categories (name, sort_order, created_at, updated_at) VALUES ('สื่อการนำเสนอ', 10, NOW(), NOW())
         ON DUPLICATE KEY UPDATE sort_order = 10, updated_at = NOW()`,
    );
    const categoryId = await findId(connection, 'SELECT id FROM media_categories WHERE name = ? LIMIT 1', ['สื่อการนำเสนอ']);
    // Two clips so the next-clip countdown and the locked playlist can be shown.
    // Both embed the same public demo video (YOUTUBE_ID); duration_sec is that
    // video's real length (1344 s), so completion maths matches the player.
    const clips = [
        {
            title: 'สื่อสารในที่ทำงานอย่างชัดเจน',
            description: 'วิดีโอสาธิตสำหรับคอร์สสื่อ ตอนที่ 1',
            segments: [
                { start: 0, end: 18, text: 'ยินดีต้อนรับสู่บทเรียนการสื่อสารในที่ทำงาน' },
                { start: 18, end: 46, text: 'เริ่มจากการกำหนดเป้าหมายและผู้รับสารให้ชัดเจน' },
                { start: 46, end: 78, text: 'ใช้ภาษากระชับและตรวจสอบความเข้าใจร่วมกัน' },
                { start: 78, end: 112, text: 'สรุปสิ่งที่ตกลงและระบุขั้นตอนถัดไปทุกครั้ง' },
            ],
        },
        {
            title: 'ฝึกนำเสนอให้มั่นใจ',
            description: 'วิดีโอสาธิตสำหรับคอร์สสื่อ ตอนที่ 2',
            segments: [
                { start: 0, end: 20, text: 'บทนี้ฝึกการเปิดการนำเสนอให้น่าสนใจ' },
                { start: 20, end: 55, text: 'สบตาผู้ฟังและพูดช้าลงเมื่อถึงประเด็นสำคัญ' },
                { start: 55, end: 95, text: 'ใช้ตัวอย่างจริงหนึ่งเรื่องเพื่อให้ผู้ฟังจำได้' },
                { start: 95, end: 130, text: 'ปิดท้ายด้วยการสรุปสามประเด็นและเปิดให้ถาม' },
            ],
        },
    ];
    const itemIds = [];
    for (const clip of clips) {
        const existingItem = await one(connection, 'SELECT id FROM media_items WHERE title = ? LIMIT 1', [clip.title]);
        if (existingItem?.id) {
            await connection.query(
                `UPDATE media_items SET category_id = ?, description = ?, type = 'YOUTUBE', youtube_id = ?, duration_sec = ?,
                 thumbnail_path = '/images/course.png', tags = ?, active = 1, created_by = ?, updated_at = NOW() WHERE id = ?`,
                [categoryId, clip.description, YOUTUBE_ID, YOUTUBE_DURATION_SEC, JSON.stringify(['การสื่อสาร', 'การนำเสนอ']), instructorId, existingItem.id],
            );
        } else {
            await connection.query(
                `INSERT INTO media_items (category_id, title, description, type, youtube_id, duration_sec, thumbnail_path, tags, active, created_by, created_at, updated_at)
                 VALUES (?, ?, ?, 'YOUTUBE', ?, ?, '/images/course.png', ?, 1, ?, NOW(), NOW())`,
                [categoryId, clip.title, clip.description, YOUTUBE_ID, YOUTUBE_DURATION_SEC, JSON.stringify(['การสื่อสาร', 'การนำเสนอ']), instructorId],
            );
        }
        const clipId = await findId(connection, 'SELECT id FROM media_items WHERE title = ? LIMIT 1', [clip.title]);
        await connection.query(
            `INSERT INTO transcripts (media_item_id, source, status, attempts, segments, language, edited_by, created_at, updated_at)
             VALUES (?, 'YOUTUBE', 'DONE', 1, ?, 'th', ?, NOW(), NOW())
             ON DUPLICATE KEY UPDATE source = 'YOUTUBE', status = 'DONE', attempts = 1, segments = VALUES(segments), language = 'th', edited_by = VALUES(edited_by), last_error = NULL, updated_at = NOW()`,
            [clipId, JSON.stringify(clip.segments), instructorId],
        );
        itemIds.push(clipId);
    }
    const itemId = itemIds[0];
    const existingMediaCourse = await one(connection, 'SELECT id FROM media_courses WHERE title = ? LIMIT 1', ['การนำเสนออย่างมั่นใจ']);
    if (existingMediaCourse?.id) {
        await connection.query(
            `UPDATE media_courses SET category_id = ?, description = ?, cover_path = '/images/course.png', is_public = 1,
             seek_policy = 'NO_SKIP_UNWATCHED', completion_mode = 'ALL_ITEMS', completion_percent = NULL, created_by = ?, updated_at = NOW() WHERE id = ?`,
            [categoryId, 'คอร์สสื่อพร้อมวิดีโอและข้อความถอดเสียงภาษาไทย', instructorId, existingMediaCourse.id],
        );
    } else {
        await connection.query(
            `INSERT INTO media_courses (category_id, title, description, cover_path, is_public, seek_policy, completion_mode, created_by, created_at, updated_at)
             VALUES (?, 'การนำเสนออย่างมั่นใจ', 'คอร์สสื่อพร้อมวิดีโอและข้อความถอดเสียงภาษาไทย', '/images/course.png', 1, 'NO_SKIP_UNWATCHED', 'ALL_ITEMS', ?, NOW(), NOW())`,
            [categoryId, instructorId],
        );
    }
    const mediaCourseId = await findId(connection, 'SELECT id FROM media_courses WHERE title = ? LIMIT 1', ['การนำเสนออย่างมั่นใจ']);
    for (const [index, clipId] of itemIds.entries()) {
        await connection.query(
            `INSERT INTO media_course_items (media_course_id, media_item_id, sort_order) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order)`,
            [mediaCourseId, clipId, index + 1],
        );
    }
    return { mediaCourseId, itemId, itemIds };
}

async function ensureLearningPath(connection, organizationId, instructorId, courseIds) {
    await connection.query(
        `INSERT INTO learning_paths (organization_id, code, title, description, level, audience, cover_path, has_certificate, outcome_line, status, created_by)
         VALUES (?, 'DEMO-OFFICE-PATH', 'เส้นทางทักษะสำนักงานดิจิทัล', 'เส้นทางเรียนสาธิตที่รวมการจัดการข้อมูลและการสื่อสาร', 'beginner', 'พนักงานใหม่', '/images/course.png', 1, 'ทำงานเอกสารและข้อมูลได้มั่นใจขึ้น', 'published', ?)
         ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description), level = 'beginner', audience = VALUES(audience),
            cover_path = VALUES(cover_path), has_certificate = 1, outcome_line = VALUES(outcome_line), status = 'published', created_by = VALUES(created_by)`,
        [organizationId, instructorId],
    );
    const pathId = await findId(connection, 'SELECT id FROM learning_paths WHERE organization_id = ? AND code = ? LIMIT 1', [organizationId, 'DEMO-OFFICE-PATH']);
    for (const [index, courseId] of courseIds.entries()) {
        await connection.query(
            `INSERT INTO learning_path_courses (learning_path_id, course_id, organization_id, order_no, is_required)
             VALUES (?, ?, ?, ?, 1) ON DUPLICATE KEY UPDATE order_no = VALUES(order_no), is_required = 1`,
            [pathId, courseId, organizationId, index + 1],
        );
    }
    return pathId;
}

async function ensureQuiz(connection, courseId, sectionId, primaryEnrollmentId, secondaryEnrollmentId) {
    const existingQuiz = await one(connection, 'SELECT id FROM quizzes WHERE course_id = ? AND section_id = ? LIMIT 1', [courseId, sectionId]);
    if (existingQuiz?.id) {
        await connection.query(
            `UPDATE quizzes SET title = 'แบบทดสอบ Excel เบื้องต้น', passing_score = 70, time_limit_min = 10,
             max_attempts = 2, status = 'published' WHERE id = ?`,
            [existingQuiz.id],
        );
    } else {
        await connection.query(
            `INSERT INTO quizzes (course_id, section_id, title, passing_score, time_limit_min, max_attempts, status)
             VALUES (?, ?, 'แบบทดสอบ Excel เบื้องต้น', 70, 10, 2, 'published')`,
            [courseId, sectionId],
        );
    }
    const quizId = await findId(connection, 'SELECT id FROM quizzes WHERE course_id = ? AND section_id = ? LIMIT 1', [courseId, sectionId]);
    const choices = JSON.stringify([{ id: 'a', text: 'SUM' }, { id: 'b', text: 'COUNT' }, { id: 'c', text: 'ROUND' }]);
    const existingQuestion = await one(connection, 'SELECT id FROM quiz_questions WHERE quiz_id = ? AND order_no = 1 LIMIT 1', [quizId]);
    if (existingQuestion?.id) {
        await connection.query(
            `UPDATE quiz_questions SET question_text = 'หากต้องการรวมยอดตัวเลขในหลายเซลล์ ควรใช้ฟังก์ชันใด',
             question_type = 'single_choice', choices_json = ?, correct_answer_ids = ? WHERE id = ?`,
            [choices, JSON.stringify(['a']), existingQuestion.id],
        );
    } else {
        await connection.query(
            `INSERT INTO quiz_questions (quiz_id, question_text, question_type, choices_json, correct_answer_ids, order_no)
             VALUES (?, 'หากต้องการรวมยอดตัวเลขในหลายเซลล์ ควรใช้ฟังก์ชันใด', 'single_choice', ?, ?, 1)`,
            [quizId, choices, JSON.stringify(['a'])],
        );
    }
    const attempts = [
        [primaryEnrollmentId, 1, 88, 1],
        [secondaryEnrollmentId, 1, 45, 0],
        [secondaryEnrollmentId, 2, 50, 0],
    ];
    for (const [enrollmentId, attemptNo, score, passed] of attempts) {
        await connection.query(
            `INSERT INTO quiz_attempts (quiz_id, enrollment_id, course_id, attempt_no, score, passed, answers_json, submitted_at, timed_out)
             VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), 0)
             ON DUPLICATE KEY UPDATE score = VALUES(score), passed = VALUES(passed), answers_json = VALUES(answers_json), submitted_at = NOW(), timed_out = 0`,
            [quizId, enrollmentId, courseId, attemptNo, score, passed, JSON.stringify({ q1: passed ? 'a' : 'b' })],
        );
    }
}

async function ensureNotifications(connection, organizationId, adminId, learnerId) {
    const notifications = [
        ['DEMO_SEED_WELCOME', 'ยินดีต้อนรับสู่ข้อมูลสาธิต', 'คุณสามารถเริ่มเรียนคอร์สที่เปิดรับได้แล้ว', null],
        ['DEMO_SEED_PENDING', 'คำขอสมัครกำลังรออนุมัติ', 'ผู้ดูแลจะตรวจสอบคำขอของคุณในคอร์ส PDPA', dateAt(-1)],
    ];
    for (const [type, title, message, readAt] of notifications) {
        const existing = await one(connection, 'SELECT id FROM notifications WHERE organization_id = ? AND type = ? LIMIT 1', [organizationId, type]);
        if (existing?.id) {
            await connection.query('UPDATE notifications SET title = ?, message = ?, payload_json = ?, created_by = ? WHERE id = ?', [title, message, JSON.stringify({ category: 'COURSE', severity: 'info', actionUrl: '/my-learning' }), adminId, existing.id]);
        } else {
            await connection.query(
                `INSERT INTO notifications (organization_id, type, title, message, payload_json, created_by)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [organizationId, type, title, message, JSON.stringify({ category: 'COURSE', severity: 'info', actionUrl: '/my-learning' }), adminId],
            );
        }
        const notificationId = await findId(connection, 'SELECT id FROM notifications WHERE organization_id = ? AND type = ? LIMIT 1', [organizationId, type]);
        await connection.query(
            `INSERT INTO notification_recipients (notification_id, user_id, delivered_at, read_at)
             VALUES (?, ?, NOW(), ?) ON DUPLICATE KEY UPDATE delivered_at = NOW(), read_at = VALUES(read_at)`,
            [notificationId, learnerId, readAt],
        );
    }
}

async function countSeedRows(connection, organizationId) {
    const queries = {
        users: "SELECT COUNT(*) AS total FROM users WHERE username LIKE 'demo-%'",
        categories: "SELECT COUNT(*) AS total FROM categories WHERE organization_id = ? AND code LIKE 'DEMO-%'",
        courses: "SELECT COUNT(*) AS total FROM courses WHERE organization_id = ? AND course_code LIKE 'DEMO-%'",
        rounds: "SELECT COUNT(*) AS total FROM cohorts WHERE organization_id = ? AND code LIKE 'DEMO-%'",
        enrollments: "SELECT COUNT(*) AS total FROM enrollments WHERE organization_id = ? AND course_id IN (SELECT id FROM courses WHERE organization_id = ? AND course_code LIKE 'DEMO-%')",
        certificates: "SELECT COUNT(*) AS total FROM certificates WHERE enrollment_id IN (SELECT id FROM enrollments WHERE organization_id = ? AND course_id IN (SELECT id FROM courses WHERE organization_id = ? AND course_code LIKE 'DEMO-%')) OR learning_path_id IN (SELECT id FROM learning_paths WHERE organization_id = ? AND code = 'DEMO-OFFICE-PATH')",
        mediaItems: "SELECT COUNT(*) AS total FROM media_items WHERE title IN ('สื่อสารในที่ทำงานอย่างชัดเจน', 'ฝึกนำเสนอให้มั่นใจ')",
        transcripts: "SELECT COUNT(*) AS total FROM transcripts WHERE media_item_id IN (SELECT id FROM media_items WHERE title IN ('สื่อสารในที่ทำงานอย่างชัดเจน', 'ฝึกนำเสนอให้มั่นใจ'))",
        paths: "SELECT COUNT(*) AS total FROM learning_paths WHERE organization_id = ? AND code = 'DEMO-OFFICE-PATH'",
        reviews: "SELECT COUNT(*) AS total FROM course_reviews WHERE enrollment_id IN (SELECT id FROM enrollments WHERE organization_id = ? AND course_id IN (SELECT id FROM courses WHERE organization_id = ? AND course_code = 'DEMO-PDPA-COMPLETE'))",
        notifications: "SELECT COUNT(*) AS total FROM notifications WHERE organization_id = ? AND type LIKE 'DEMO_SEED_%'",
        helpArticles: "SELECT COUNT(*) AS total FROM help_articles",
        contactMessages: "SELECT COUNT(*) AS total FROM contact_messages WHERE email LIKE 'demo-contact-%'",
        notes: "SELECT COUNT(*) AS total FROM learner_notes WHERE body IN ('ทบทวนสูตรพื้นฐานก่อนทำแบบฝึกหัด', 'ควรตรวจสอบช่วงข้อมูลก่อนสร้างตารางสรุป', 'การสบตาช่วยให้การนำเสนอเป็นธรรมชาติมากขึ้น', 'สรุปประเด็นสำคัญไว้สำหรับทบทวนก่อนประชุม', 'คอร์สนี้มีตัวอย่างการใช้งานจริงที่ดี') AND deleted_at IS NULL",
    };
    const counts = {};
    for (const [name, sql] of Object.entries(queries)) {
        const parameters = (sql.match(/\?/g) || []).length;
        const values = Array(parameters).fill(organizationId);
        counts[name] = Number((await one(connection, sql, values))?.total || 0);
    }
    return counts;
}

async function ensureHelpContent(connection) {
    const categories = [
        ['account', 'บัญชีผู้ใช้', 'user'], ['learning', 'การเรียน', 'book-open'], ['certificates', 'ใบประกาศนียบัตร', 'award'], ['quizzes', 'แบบทดสอบ', 'clipboard-check'], ['technical', 'ปัญหาทางเทคนิค', 'wrench'],
    ];
    const articles = [
        ['account', 'register', 'สมัครสมาชิก', 'เลือกสมัครสมาชิก กรอกชื่อผู้ใช้ อีเมล และรหัสผ่าน แล้วตรวจสอบกล่องจดหมายเพื่อยืนยันอีเมลก่อนเข้าสู่ระบบ'],
        ['account', 'verify-email', 'ยืนยันอีเมล', 'ลิงก์ยืนยันอีเมลใช้ได้ 24 ชั่วโมงและใช้ได้ครั้งเดียว หากลิงก์หมดอายุให้กดส่งอีเมลยืนยันอีกครั้งจากหน้าเข้าสู่ระบบ'],
        ['account', 'login', 'เข้าสู่ระบบไม่ได้', 'ตรวจสอบชื่อผู้ใช้หรืออีเมลและรหัสผ่าน หากบัญชียังไม่ยืนยันอีเมล ระบบจะแสดงปุ่มส่งลิงก์ยืนยันอีกครั้ง'],
        ['account', 'password', 'ลืมรหัสผ่าน', 'ใช้หน้าลืมรหัสผ่านเพื่อขอลิงก์ตั้งรหัสผ่านใหม่ ห้ามส่งรหัสผ่านให้ผู้อื่น'],
        ['learning', 'find-course', 'ค้นหาหลักสูตร', 'ใช้หน้าค้นหาหรือกรองหลักสูตรด้วยหมวดหมู่ ระดับ และรูปแบบการเรียน หลักสูตรสาธารณะที่เปิดรอบเรียนจะแสดงในแค็ตตาล็อก'],
        ['learning', 'enroll', 'สมัครเรียน', 'เปิดหน้าหลักสูตร เลือกรอบที่เปิดรับสมัคร แล้วกดสมัครเรียน บางรอบต้องรอผู้ดูแลอนุมัติ'],
        ['learning', 'progress', 'ดูความคืบหน้าการเรียน', 'หลังเข้าสู่ระบบ ให้เปิดเมนูหลักสูตรของฉันเพื่อดูสถานะและความคืบหน้า ความคืบหน้าจะบันทึกเมื่อเรียนเนื้อหาตามเงื่อนไข'],
        ['learning', 'round-dates', 'วันเปิดและปิดการเรียน', 'แต่ละรอบมีวันรับสมัครและช่วงเวลาเรียนต่างกัน เมื่อหมดช่วงเรียนจะเปิดเนื้อหาใหม่ไม่ได้ แต่ประวัติการเรียนยังคงอยู่'],
        ['certificates', 'certificate-eligibility', 'เงื่อนไขการได้รับใบประกาศ', 'หลักสูตรหรือรอบที่เปิดใบประกาศจะออกใบประกาศหลังเรียนครบตามเงื่อนไข บางรอบต้องรอการอนุมัติจากผู้ดูแล'],
        ['certificates', 'verify-certificate', 'ตรวจสอบใบประกาศ', 'ใช้รหัสตรวจสอบบนใบประกาศที่หน้า Verify เพื่อดูสถานะการออกใบประกาศ รหัสที่ไม่ถูกต้องจะแสดงว่าไม่พบข้อมูล'],
        ['certificates', 'certificate-missing', 'ไม่พบใบประกาศ', 'ตรวจสอบว่าคุณเรียนครบและผ่านเงื่อนไขของรอบแล้ว หากยังไม่พบ ให้ติดต่อผู้ดูแลผ่านแบบฟอร์มติดต่อ'],
        ['certificates', 'certificate-print', 'พิมพ์ใบประกาศ', 'การพิมพ์ขึ้นอยู่กับการตั้งค่าของรอบเรียน หากไม่มีปุ่มพิมพ์ แสดงว่ารอบนั้นอาจไม่อนุญาต'],
        ['quizzes', 'quiz-start', 'เริ่มทำแบบทดสอบ', 'เปิดแบบทดสอบจากหน้าหลักสูตรเมื่อมีสิทธิ์เรียน อ่านคำแนะนำ จำนวนครั้ง และเวลาที่กำหนดก่อนเริ่ม'],
        ['quizzes', 'quiz-time', 'หมดเวลาระหว่างทำแบบทดสอบ', 'ระบบจะบันทึกผลตามเวลาที่กำหนด เมื่อหมดเวลาไม่สามารถส่งคำตอบเพิ่มได้ โปรดติดต่อผู้ดูแลหากเกิดปัญหาทางเทคนิค'],
        ['quizzes', 'quiz-attempts', 'จำนวนครั้งในการทำแบบทดสอบ', 'บางแบบทดสอบกำหนดจำนวนครั้ง หากใช้ครบแล้วระบบจะไม่อนุญาตให้เริ่มใหม่ ผู้ดูแลอาจช่วยตรวจสอบได้ตามนโยบายหลักสูตร'],
        ['quizzes', 'quiz-result', 'ดูผลแบบทดสอบ', 'หลังส่งคำตอบ ระบบจะแสดงผลตามการตั้งค่าของหลักสูตร บางแบบทดสอบอาจไม่แสดงเฉลย'],
        ['technical', 'browser', 'เบราว์เซอร์ที่แนะนำ', 'ใช้ Chrome, Edge, Firefox หรือ Safari เวอร์ชันปัจจุบัน เปิดใช้ JavaScript และอนุญาตคุกกี้สำหรับเว็บไซต์นี้'],
        ['technical', 'video', 'วิดีโอเล่นไม่ได้', 'ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต ลองรีเฟรชหน้า หรือปิดส่วนขยายที่บล็อกสื่อ หากยังพบปัญหาให้แจ้งรายละเอียดผ่านแบบฟอร์มติดต่อ'],
        ['technical', 'contact-support', 'แจ้งปัญหาทางเทคนิค', 'เลือกหัวข้อปัญหาทางเทคนิคในหน้าติดต่อ ระบุอุปกรณ์ เบราว์เซอร์ และขั้นตอนที่ทำให้เกิดปัญหาโดยไม่ส่งรหัสผ่าน'],
        ['technical', 'pdpa-delete', 'ขอลบข้อมูลส่วนบุคคล', 'เลือกหัวข้อ ขอลบข้อมูลส่วนบุคคล (PDPA) ในหน้าติดต่อ ผู้ดูแลจะตรวจสอบและดำเนินการเป็นรายกรณี ระบบไม่มีการลบข้อมูลอัตโนมัติ'],
    ];
    for (const [index, [slug, title, iconKey]] of categories.entries()) {
        await connection.query('INSERT INTO help_categories (slug, title, sort_order, icon_key) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE title = VALUES(title), sort_order = VALUES(sort_order), icon_key = VALUES(icon_key)', [slug, title, index + 1, iconKey]);
    }

    for (const [index, [categorySlug, slug, title, body]] of articles.entries()) {
        const categoryId = await findId(connection, 'SELECT id FROM help_categories WHERE slug = ? LIMIT 1', [categorySlug]);
        await connection.query('INSERT INTO help_articles (category_id, slug, title, body, sort_order, popular, published, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, NOW()) ON DUPLICATE KEY UPDATE category_id = VALUES(category_id), title = VALUES(title), body = VALUES(body), sort_order = VALUES(sort_order), popular = VALUES(popular), published = 1, updated_at = NOW()', [categoryId, slug, title, body, index + 1, index < 8 ? 1 : 0]);
    }
    const contactSeeds = [
        ['technical', 'demo-contact-technical@skillup.local', 'วิดีโอ', 'ตัวอย่างข้อความแจ้งปัญหาวิดีโอ', 'new'],
        ['pdpa', 'demo-contact-pdpa@skillup.local', 'PDPA', 'ตัวอย่างคำขอลบข้อมูลส่วนบุคคล', 'handled'],
    ];
    for (const [topic, email, subject, message, status] of contactSeeds) {
        const existing = await one(connection, 'SELECT id FROM contact_messages WHERE email = ? ORDER BY id LIMIT 1', [email]);
        if (existing?.id) {
            await connection.query('UPDATE contact_messages SET topic = ?, name = ?, subject = ?, message = ?, status = ?, ip_hash = ?, handled_at = ? WHERE id = ?', [topic, 'ผู้ทดสอบสาธิต', subject, message, status, 'demo-contact-ip', status === 'handled' ? new Date() : null, existing.id]);
        } else {
            await connection.query('INSERT INTO contact_messages (topic, name, email, subject, message, status, ip_hash, handled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [topic, 'ผู้ทดสอบสาธิต', email, subject, message, status, 'demo-contact-ip', status === 'handled' ? new Date() : null]);
        }
    }

}

async function ensureLearnerNotes(connection, learnerId, seeded, mediaItemId = null) {
    const notes = [
        [seeded.learning.courseId, seeded.learning.sectionId, null, 42, 'ทบทวนสูตรพื้นฐานก่อนทำแบบฝึกหัด'],
        [seeded.learning.courseId, seeded.learning.sectionId, null, 125, 'ควรตรวจสอบช่วงข้อมูลก่อนสร้างตารางสรุป'],
        [seeded.media.courseId, seeded.media.sectionId, mediaItemId, 18, 'การสบตาช่วยให้การนำเสนอเป็นธรรมชาติมากขึ้น'],
        [seeded.media.courseId, seeded.media.sectionId, mediaItemId, 96, 'สรุปประเด็นสำคัญไว้สำหรับทบทวนก่อนประชุม'],
        [seeded.media.courseId, null, null, null, 'คอร์สนี้มีตัวอย่างการใช้งานจริงที่ดี'],
    ];
    for (const [courseId, sectionId, noteMediaItemId, positionSeconds, body] of notes) {
        const existing = await one(
            connection,
            'SELECT id FROM learner_notes WHERE user_id = ? AND course_id = ? AND body = ? AND deleted_at IS NULL LIMIT 1',
            [learnerId, courseId, body],
        );
        if (existing?.id) {
            await connection.query('UPDATE learner_notes SET media_item_id = ? WHERE id = ?', [noteMediaItemId, existing.id]);
        } else {
            await connection.query(
                `INSERT INTO learner_notes (user_id, course_id, section_id, media_item_id, position_seconds, body, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                [learnerId, courseId, sectionId, noteMediaItemId, positionSeconds, body],
            );
        }
    }
}

async function runAssessmentSeed() {
    await execFileAsync(process.execPath, ['scripts/seed-skills-assessment.mjs', '--apply'], {
        env: {
            ...process.env,
            DB_HOST: database.hostname,
            DB_PORT: String(database.port || 3306),
            DB_USER: decodeURIComponent(database.username),
            DB_PASSWORD: decodeURIComponent(database.password),
            DB_NAME: decodeURIComponent(database.pathname.replace(/^\//, '')),
        },
    });
}

let connection;
let stage = 'connecting';
try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    stage = 'organization';
    const defaultOrgCode = String(process.env.DEFAULT_ORG_CODE || 'LMS').trim() || 'LMS';
    const defaultOrgSlug = String(process.env.DEFAULT_ORG_SLUG || 'lms').trim() || 'lms';
    const defaultOrgName = String(process.env.DEFAULT_ORG_NAME || 'LMS Enterprise').trim() || 'LMS Enterprise';
    let organization = await one(connection, 'SELECT id FROM organizations WHERE code = ? OR slug = ? LIMIT 1', [defaultOrgCode, defaultOrgSlug]);
    if (!organization?.id) {
        await connection.query(
            `INSERT INTO organizations (code, slug, name, status) VALUES (?, ?, ?, 'active')`,
            [defaultOrgCode, defaultOrgSlug, defaultOrgName],
        );
        organization = await one(connection, 'SELECT id FROM organizations WHERE code = ? LIMIT 1', [defaultOrgCode]);
    }
    if (!organization?.id) throw new Error('The default organization could not be created.');
    const organizationId = asId(organization);

    const accounts = {};
    stage = 'accounts';
    for (const user of [
        { key: 'admin', username: 'demo-admin', email: 'demo-admin@local.test', role: 'ADMIN', firstName: 'ผู้ดูแล', lastName: 'สาธิต' },
        { key: 'instructor', username: 'demo-instructor', email: 'demo-instructor@local.test', role: 'INSTRUCTOR', firstName: 'อาจารย์', lastName: 'สาธิต', bio: 'ผู้สอนสาธิตด้านทักษะดิจิทัล', headline: 'วิทยากรทักษะสำนักงาน' },
        { key: 'learner', username: 'demo-learner', email: 'demo-learner@local.test', role: 'LEARNER', firstName: 'มานี', lastName: 'เรียนรู้' },
        { key: 'learner2', username: 'demo-learner-2', email: 'demo-learner-2@local.test', role: 'LEARNER', firstName: 'มานะ', lastName: 'ฝึกฝน' },
        { key: 'reviewer', username: 'demo-reviewer', email: 'demo-reviewer@local.test', role: 'LEARNER', firstName: 'ปิติ', lastName: 'รีวิว' },
        { key: 'reviewer2', username: 'demo-reviewer-2', email: 'demo-reviewer-2@local.test', role: 'LEARNER', firstName: 'นิดา', lastName: 'แบ่งปัน' },
        { key: 'reviewer3', username: 'demo-reviewer-3', email: 'demo-reviewer-3@local.test', role: 'LEARNER', firstName: 'วิชัย', lastName: 'เรียนดี' },
        { key: 'reviewer4', username: 'demo-reviewer-4', email: 'demo-reviewer-4@local.test', role: 'LEARNER', firstName: 'กานดา', lastName: 'ทบทวน' },
        { key: 'reviewer5', username: 'demo-reviewer-5', email: 'demo-reviewer-5@local.test', role: 'LEARNER', firstName: 'สมชาย', lastName: 'ทดลอง' },
        { key: 'closed', username: 'demo-closed', email: 'demo-closed@local.test', role: 'LEARNER', firstName: 'บัญชี', lastName: 'ปิดแล้ว' },
        { key: 'trashed5', username: 'demo-trashed-5', email: 'demo-trashed-5@local.test', role: 'LEARNER', firstName: 'ถังขยะ', lastName: 'ห้าวัน' },
        { key: 'deleted31', username: 'demo-deleted-31', email: 'demo-deleted-31@local.test', role: 'LEARNER', firstName: 'ถังขยะ', lastName: 'สามสิบเอ็ดวัน' },
    ]) {
        accounts[user.key] = await upsertUser(connection, user);
        await ensureRoleMembership(connection, organizationId, accounts[user.key].userId, user.role);
    }
    stage = 'phase2-fixtures';
    await ensurePhase2Fixtures(connection, organizationId, accounts);

    const categories = {};
    stage = 'categories';
    for (const category of [
        { key: 'office', code: 'DEMO-OFFICE', slug: 'demo-office', name: 'ทักษะสำนักงาน' },
        { key: 'safety', code: 'DEMO-SAFETY', slug: 'demo-safety', name: 'ความปลอดภัยในการทำงาน' },
        { key: 'compliance', code: 'DEMO-COMPLIANCE', slug: 'demo-compliance', name: 'กฎหมายและการคุ้มครองข้อมูล' },
    ]) categories[category.key] = await ensureCategory(connection, organizationId, category);

    stage = 'media';
    const media = await ensureMedia(connection, accounts.instructor.userId);
    const courseSpecs = [
        { key: 'open', code: 'DEMO-GS-OPEN', roundCode: 'DEMO-GS-OPEN-R1', category: 'office', title: 'Google Sheets เริ่มต้นใช้งาน', description: 'เรียนรู้การจัดตารางและแบ่งปันข้อมูลร่วมกัน', outcome: 'สร้างตารางทำงานร่วมกันได้', minutes: 45, state: 'เปิดรับและยังไม่ได้ลงทะเบียน', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45 },
        { key: 'approval', code: 'DEMO-PDPA-APPROVAL', roundCode: 'DEMO-PDPA-APPROVAL-R1', category: 'compliance', title: 'PDPA สำหรับพนักงาน', description: 'เข้าใจหลักการคุ้มครองข้อมูลส่วนบุคคลในงานประจำ', outcome: 'ตัดสินใจใช้ข้อมูลได้อย่างรับผิดชอบ', minutes: 60, state: 'ต้องขออนุมัติ', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45, approval: true },
        { key: 'full', code: 'DEMO-SAFETY-FULL', roundCode: 'DEMO-SAFETY-FULL-R1', category: 'safety', title: 'ความปลอดภัยในที่ทำงาน', description: 'ทบทวนการประเมินความเสี่ยงและการแจ้งเหตุ', outcome: 'ปฏิบัติตามแนวทางความปลอดภัยได้', minutes: 50, state: 'ที่นั่งเต็ม', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45, maxLearners: 1 },
        { key: 'closed', code: 'DEMO-EXCEL-CLOSED', roundCode: 'DEMO-EXCEL-CLOSED-R1', category: 'office', title: 'Excel จัดการข้อมูล', description: 'ฝึกใช้สูตรพื้นฐานและการจัดระเบียบข้อมูล', outcome: 'จัดการตารางข้อมูลเบื้องต้นได้', minutes: 75, state: 'ปิดรับสมัครแล้ว', registrationStart: -30, registrationEnd: -1, learningStart: -14, learningEnd: 45 },
        { key: 'learning', code: 'DEMO-EXCEL-LEARNING', roundCode: 'DEMO-EXCEL-LEARNING-R1', category: 'office', title: 'Excel เพื่อการทำงาน', description: 'ฝึกสูตรและตารางสรุปเพื่อใช้ในงานจริง', outcome: 'วิเคราะห์ข้อมูลระดับพื้นฐานได้', minutes: 90, state: 'ลงทะเบียนและกำลังเรียน', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45, certificate: true },
        { key: 'future', code: 'DEMO-SHEETS-FUTURE', roundCode: 'DEMO-SHEETS-FUTURE-R1', category: 'office', title: 'Google Sheets วางแผนงาน', description: 'คอร์สสำหรับรอบเรียนที่ยังไม่เปิด', outcome: 'วางแผนงานด้วยตารางร่วมกันได้', minutes: 45, state: 'ยังไม่เปิดเรียน', registrationStart: 7, registrationEnd: 21, learningStart: 14, learningEnd: 60 },
        { key: 'expired', code: 'DEMO-EXCEL-EXPIRED', roundCode: 'DEMO-EXCEL-EXPIRED-R1', category: 'office', title: 'Excel สรุปรายงาน', description: 'ตัวอย่างคอร์สที่สิ้นสุดช่วงเรียนแล้ว', outcome: 'สรุปรายงานได้เป็นระบบ', minutes: 60, state: 'หมดเวลาการเรียน', registrationStart: -90, registrationEnd: -60, learningStart: -59, learningEnd: -20 },
        { key: 'completed', code: 'DEMO-PDPA-COMPLETE', roundCode: 'DEMO-PDPA-COMPLETE-R1', category: 'compliance', title: 'PDPA ภาคปฏิบัติ', description: 'กรณีศึกษาการดูแลข้อมูลลูกค้าและเพื่อนร่วมงาน', outcome: 'ใช้หลัก PDPA กับสถานการณ์จริงได้', minutes: 70, state: 'เรียนจบพร้อมใบประกาศ', registrationStart: -60, registrationEnd: 30, learningStart: -50, learningEnd: 60, certificate: true },
        { key: 'exam', code: 'DEMO-EXAM-BANK', roundCode: 'DEMO-EXAM-BANK-R1', category: 'office', title: 'สอบวัดผลทักษะการทำงาน', description: 'ข้อสอบสุ่มจากคลังข้อสอบ: Excel, PDPA และความปลอดภัย', outcome: 'วัดผลความเข้าใจพื้นฐานในการทำงาน', minutes: 20, state: 'สอบจากคลังข้อสอบ', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45 },
        { key: 'media', code: 'DEMO-MEDIA-PRESENT', roundCode: 'DEMO-MEDIA-PRESENT-R1', category: 'office', title: 'การนำเสนออย่างมั่นใจ', description: 'คอร์สสื่อพร้อมข้อความถอดเสียงภาษาไทย', outcome: 'สื่อสารประเด็นสำคัญได้ชัดเจน', minutes: 40, state: 'คอร์สสื่อพร้อมเพลเยอร์', registrationStart: -14, registrationEnd: 14, learningStart: -7, learningEnd: 45, certificate: true },
    ];
    const seeded = {};
    stage = 'courses';
    for (const spec of courseSpecs) {
        const course = await ensureCourse(connection, organizationId, accounts.instructor.userId, categories[spec.category], spec, spec.key === 'media' ? media.mediaCourseId : null);
        seeded[spec.key] = { ...course, roundId: await ensureRound(connection, organizationId, course.courseId, spec), spec };
    }

    stage = 'enrollments';
    const inProgressId = await ensureEnrollment(connection, { organizationId, userId: accounts.learner.userId, courseId: seeded.learning.courseId, cohortId: seeded.learning.roundId, status: 'in_progress', progress: 55, start: dateAt(-7), end: dateAt(45) });
    stage = 'enrollment quiz learner';
    const quizLearnerId = await ensureEnrollment(connection, { organizationId, userId: accounts.learner2.userId, courseId: seeded.learning.courseId, cohortId: seeded.learning.roundId, status: 'enrolled', progress: 20, start: dateAt(-7), end: dateAt(45) });
    stage = 'enrollment pending';
    await ensureEnrollment(connection, { organizationId, userId: accounts.learner.userId, courseId: seeded.approval.courseId, cohortId: seeded.approval.roundId, status: 'pending', progress: 0, start: null, end: null });
    stage = 'enrollment full';
    await ensureEnrollment(connection, { organizationId, userId: accounts.learner2.userId, courseId: seeded.full.courseId, cohortId: seeded.full.roundId, status: 'enrolled', progress: 15, start: dateAt(-7), end: dateAt(45) });
    stage = 'expired in-progress enrollment';
    // B1.3g: the learner started, but the round learning window is now over.
    await ensureEnrollment(connection, { organizationId, userId: accounts.learner.userId, courseId: seeded.expired.courseId, cohortId: seeded.expired.roundId, status: 'in_progress', progress: 10, start: dateAt(-59), end: dateAt(-20) });

    const completedEnrollmentIds = [];
    stage = 'completed enrollments';
    for (const account of [accounts.learner, accounts.learner2, accounts.reviewer, accounts.reviewer2, accounts.reviewer3, accounts.reviewer4, accounts.reviewer5]) {
        completedEnrollmentIds.push(await ensureEnrollment(connection, { organizationId, userId: account.userId, courseId: seeded.completed.courseId, cohortId: seeded.completed.roundId, status: 'completed', progress: 100, start: dateAt(-50), end: dateAt(60), completed: dateAt(-2) }));
    }
    stage = 'questionnaire';
    await ensureQuestionnaire(
        connection,
        organizationId,
        accounts.instructor.userId,
        seeded.completed.courseId,
        seeded.learning.courseId,
        [
            { userId: accounts.learner.userId, enrollmentId: completedEnrollmentIds[0] },
            { userId: accounts.learner2.userId, enrollmentId: completedEnrollmentIds[1] },
        ],
    );
    stage = 'media enrollment';
    const mediaEnrollmentId = await ensureEnrollment(connection, { organizationId, userId: accounts.learner.userId, courseId: seeded.media.courseId, cohortId: seeded.media.roundId, status: 'completed', progress: 100, start: dateAt(-7), end: dateAt(45), completed: dateAt(-1) });
    stage = 'media access fixtures';
    // One learner per player access state (docs/specs/phase3-player.md):
    // pending approval, round not yet open, and learning window over.
    await ensureEnrollment(connection, { organizationId, userId: accounts.reviewer.userId, courseId: seeded.media.courseId, cohortId: seeded.media.roundId, status: 'pending', progress: 0, start: null, end: null });
    await ensureEnrollment(connection, { organizationId, userId: accounts.reviewer2.userId, courseId: seeded.media.courseId, cohortId: seeded.media.roundId, status: 'enrolled', progress: 0, start: dateAt(7), end: dateAt(45) });
    await ensureEnrollment(connection, { organizationId, userId: accounts.reviewer3.userId, courseId: seeded.media.courseId, cohortId: seeded.media.roundId, status: 'in_progress', progress: 30, start: dateAt(-60), end: dateAt(-1) });
    stage = 'media progress';
    await connection.query(
        `INSERT INTO media_progress (user_id, media_course_id, media_item_id, watched_seconds, max_position_sec, completed, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, NOW()) ON DUPLICATE KEY UPDATE watched_seconds = VALUES(watched_seconds), max_position_sec = VALUES(max_position_sec), completed = 1, updated_at = NOW()`,
        [accounts.learner.userId, media.mediaCourseId, media.itemId, YOUTUBE_DURATION_SEC, YOUTUBE_DURATION_SEC],
    );
    stage = 'learning progress';
    await connection.query(
        `INSERT INTO learning_progress (enrollment_id, course_id, section_id, status, progress_percent, success, \`completion\`, \`current_time\`, duration)
         VALUES (?, ?, ?, 'completed', 100, 1, 1, ?, ?)
         ON DUPLICATE KEY UPDATE status = 'completed', progress_percent = 100, success = 1, \`completion\` = 1, \`current_time\` = VALUES(\`current_time\`), duration = VALUES(duration)`,
        [mediaEnrollmentId, seeded.media.courseId, seeded.media.sectionId, YOUTUBE_DURATION_SEC, YOUTUBE_DURATION_SEC],
    );

    stage = 'question bank';
    // EXAM course bound to a bank-backed quiz (phase4-question-bank.md).
    await connection.query(
        "UPDATE courses SET authoring_type = 'EXAM', exam_category_key = ? WHERE id = ?",
        ['คลังข้อสอบทักษะการทำงาน (สาธิต)', seeded.exam.courseId],
    );
    const questionBank = await seedQuestionBank(connection, {
        organizationId,
        instructorId: accounts.instructor.userId,
        examCourseId: seeded.exam.courseId,
        examSectionId: seeded.exam.sectionId,
        examRoundId: seeded.exam.roundId,
    });
    const examEnrollmentId = await ensureEnrollment(connection, { organizationId, userId: accounts.learner.userId, courseId: seeded.exam.courseId, cohortId: seeded.exam.roundId, status: 'enrolled', progress: 0, start: dateAt(-7), end: dateAt(45) });
    // demo-learner starts every seed run with no exam attempts, so the
    // attempt flow (and its smoke check) is repeatable. Snapshots cascade.
    await connection.query('DELETE FROM quiz_attempts WHERE quiz_id = ? AND enrollment_id = ?', [questionBank.quizId, examEnrollmentId]);
    console.log(`Question bank seeded: ${JSON.stringify(questionBank)}`);

    stage = 'quiz-and-reviews';
    await ensureQuiz(connection, seeded.learning.courseId, seeded.learning.sectionId, inProgressId, quizLearnerId);
    const reviewAccounts = [accounts.learner, accounts.learner2, accounts.reviewer, accounts.reviewer2, accounts.reviewer3, accounts.reviewer4, accounts.reviewer5];
    const reviewRatings = [5, 4, 5, 3, 4, 5, 2];
    const reviewTexts = ['เนื้อหากระชับและนำไปใช้ได้ทันที', 'ตัวอย่างชัดเจน เหมาะกับงานประจำ', 'ช่วยให้เข้าใจการดูแลข้อมูลมากขึ้น', 'กรณีศึกษาช่วยให้เห็นภาพ', 'แบบฝึกหัดนำไปใช้ได้จริง', 'สรุปประเด็นได้ดี', 'อยากให้มีตัวอย่างเพิ่ม'];
    for (const [index, enrollmentId] of completedEnrollmentIds.entries()) {
        await connection.query(
            `INSERT INTO course_reviews (course_id, user_id, enrollment_id, rating, review_text, is_public, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, NOW()) ON DUPLICATE KEY UPDATE rating = VALUES(rating), review_text = VALUES(review_text), is_public = 1, updated_at = NOW()`,
            [seeded.completed.courseId, reviewAccounts[index].userId, enrollmentId, reviewRatings[index], reviewTexts[index]],
        );
    }

    stage = 'path-certificates-notifications';
    const pathId = await ensureLearningPath(connection, organizationId, accounts.instructor.userId, [seeded.open.courseId, seeded.learning.courseId, seeded.completed.courseId, seeded.media.courseId]);
    await connection.query(
        `INSERT INTO user_learning_paths (user_id, learning_path_id, assigned_by, status, progress_percent, completed_at)
         VALUES (?, ?, ?, 'in_progress', 75, NULL)
         ON DUPLICATE KEY UPDATE assigned_by = VALUES(assigned_by), status = 'in_progress', progress_percent = 75, completed_at = NULL`,
        [accounts.learner.userId, pathId, accounts.instructor.userId],
    );
    await ensureCertificate(connection, { enrollmentId: completedEnrollmentIds[0], userId: accounts.learner.userId, recipientName: 'มานี เรียนรู้', issuedById: accounts.admin.userId });
    await ensureCertificate(connection, { enrollmentId: mediaEnrollmentId, userId: accounts.learner.userId, recipientName: 'มานี เรียนรู้', issuedById: accounts.admin.userId });
    await ensureCertificate(connection, { learningPathId: pathId, userId: accounts.learner.userId, recipientName: 'มานี เรียนรู้', issuedById: accounts.admin.userId });
    stage = 'certificate integrity';
    // An issued course certificate whose holder has not answered the course's
    // required questionnaire cannot be downloaded (409 QUESTIONNAIRE_REQUIRED).
    // Fail the seed instead of shipping such a fixture.
    const [held] = await connection.query(
        `SELECT COUNT(*) AS n
         FROM certificates c
         JOIN enrollments e ON e.id = c.enrollment_id
         JOIN courses co ON co.id = e.course_id
         JOIN questionnaires q ON q.id = co.questionnaire_id
         WHERE c.status = 'issued' AND c.learning_path_id IS NULL
           AND q.enabled = 1 AND q.required_for_certificate = 1 AND q.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM questionnaire_responses r WHERE r.enrollment_id = e.id AND r.questionnaire_id = q.id)
           AND e.user_id IN (?, ?)`,
        [accounts.learner.userId, accounts.learner2.userId],
    );
    if (Number(held?.n || 0) > 0) throw new Error('A seeded issued certificate is held by its questionnaire.');
    await ensureNotifications(connection, organizationId, accounts.admin.userId, accounts.learner.userId);

    stage = 'help-and-contact';
    await ensureHelpContent(connection);
    stage = 'learner-notes';
    await ensureLearnerNotes(connection, accounts.learner.userId, seeded, media.itemId);

    stage = 'commit';
    await connection.commit();
    stage = 'assessment';
    await runAssessmentSeed();
    const counts = await countSeedRows(connection, organizationId);
    const courseIds = Object.fromEntries(Object.entries(seeded).map(([key, value]) => [key, value.courseId]));
    console.log(`Demo seed complete. Row counts: ${JSON.stringify(counts)}`);
    console.log(`Demo course IDs: ${JSON.stringify(courseIds)}`);
} catch (error) {
    if (connection) await connection.rollback();
    console.error(`Demo seed failed during ${stage} without printing connection details (${String(error?.code || 'unknown')}).`);
    process.exitCode = 1;
} finally {
    if (connection) connection.release();
    await pool.end();
}

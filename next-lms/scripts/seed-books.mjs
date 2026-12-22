import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import mariadb from 'mariadb';

dotenv.config({ path: '.env.local', quiet: true });
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') throw new Error('Refusing to seed books in production.');
const db = new URL(String(process.env.DATABASE_URL || ''));
if (!['localhost', '127.0.0.1'].includes(db.hostname)) throw new Error('Refusing non-local database.');
const pool = mariadb.createPool({ host: db.hostname, port: Number(db.port || 3306), user: decodeURIComponent(db.username), password: decodeURIComponent(db.password), database: decodeURIComponent(db.pathname.slice(1)), connectionLimit: 1 });
const root = path.resolve(process.cwd(), process.env.BOOK_STORAGE_DIR || process.env.MEDIA_STORAGE_DIR || 'storage/books');
const BOOK_KEY = 'phase6-book-demo.pdf';
const PACKAGE_TITLE = 'บทเรียนเริ่มต้น';
function pdf(text) { const stream = `BT /F1 18 Tf 72 720 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`; const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`]; let out = '%PDF-1.4\n'; const offsets = [0]; objects.forEach((obj, index) => { offsets.push(Buffer.byteLength(out)); out += `${index + 1} 0 obj\n${obj}\nendobj\n`; }); const start = Buffer.byteLength(out); out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`; return Buffer.from(out); }

async function stablePackage(conn, courseId, ownerId) {
  let [section] = await conn.query('SELECT id, lesson_package_id FROM sections WHERE course_id=? AND book_id IS NULL ORDER BY order_no, id LIMIT 1', [courseId]);
  if (!section) {
    const [last] = await conn.query('SELECT COALESCE(MAX(order_no),0) AS orderNo FROM sections WHERE course_id=?', [courseId]);
    const result = await conn.query("INSERT INTO sections (course_id,title,order_no,section_type,is_active,is_public) VALUES (?,? ,?,'lesson',1,0)", [courseId, 'บทเรียนเริ่มต้น', Number(last?.orderNo || 0) + 1]);
    section = { id: result.insertId, lesson_package_id: null };
  }
  const [existing] = await conn.query('SELECT id FROM lesson_packages WHERE course_id=? AND title=? AND deleted_at IS NULL ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, id LIMIT 1', [courseId, PACKAGE_TITLE, section?.lesson_package_id || 0]);
  let packageId = existing?.id;
  if (packageId) await conn.query("UPDATE lesson_packages SET status='published', created_by=?, updated_at=NOW() WHERE id=?", [ownerId, packageId]);
  else { const result = await conn.query("INSERT INTO lesson_packages (course_id,title,status,version,created_by,created_at,updated_at) VALUES (?,?,'published',1,?,NOW(),NOW())", [courseId, PACKAGE_TITLE, ownerId]); packageId = result.insertId; }
  // Remove only legacy duplicate seeds which are unbound and unused; this never
  // cascades a learner's progress or changes a section's established package.
  await conn.query('DELETE lp FROM lesson_packages lp LEFT JOIN sections s ON s.lesson_package_id=lp.id LEFT JOIN lesson_progress p ON p.package_id=lp.id WHERE lp.course_id=? AND lp.title=? AND lp.deleted_at IS NULL AND lp.id<>? AND s.id IS NULL AND p.package_id IS NULL', [courseId, PACKAGE_TITLE, packageId]);
  return { packageId, section };
}

async function main() {
  await fs.mkdir(root, { recursive: true });
  const conn = await pool.getConnection();
  try {
    const [owner] = await conn.query("SELECT id FROM users WHERE username='demo-instructor' LIMIT 1"); const [learner] = await conn.query("SELECT id FROM users WHERE username='demo-learner' LIMIT 1"); const [course] = await conn.query('SELECT id FROM courses WHERE id IN (50,54) ORDER BY id LIMIT 1');
    if (!owner?.id || !learner?.id || !course?.id) throw new Error('Run seed-demo.mjs first; demo users/course 50 or 54 are required.');
    await fs.writeFile(path.join(root, BOOK_KEY), pdf('GoSkillUp sample book - English filler page.'));
    const [bookRow] = await conn.query('SELECT id FROM books WHERE pdf_path=? LIMIT 1', [BOOK_KEY]);
    let bookId = bookRow?.id;
    if (bookId) await conn.query("UPDATE books SET title=?,author=?,description=?,visibility='course_only',status='published',created_by=?,updated_at=NOW() WHERE id=?", ['คู่มือเริ่มต้นการเรียนรู้', 'GoSkillUp', 'หนังสือประกอบหลักสูตร', owner.id, bookId]);
    else { const result = await conn.query("INSERT INTO books (title,author,description,category,cover_path,pdf_path,page_count,visibility,status,created_by,created_at,updated_at) VALUES (?,?,?,?,NULL,?,1,'course_only','published',?,NOW(),NOW())", ['คู่มือเริ่มต้นการเรียนรู้', 'GoSkillUp', 'หนังสือประกอบหลักสูตร', null, BOOK_KEY, owner.id]); bookId = result.insertId; }
    await conn.query('INSERT IGNORE INTO book_courses (book_id,course_id) VALUES (?,?)', [bookId, course.id]);
    await conn.query('INSERT INTO book_progress (user_id,book_id,last_page,updated_at) VALUES (?,?,1,NOW()) ON DUPLICATE KEY UPDATE last_page=1,updated_at=NOW()', [learner.id, bookId]); await conn.query('INSERT IGNORE INTO book_bookmarks (user_id,book_id,page,note) VALUES (?,?,1,?)', [learner.id, bookId, 'หน้าเริ่มต้น']);
    const { packageId, section } = await stablePackage(conn, course.id, owner.id);
    await conn.query('DELETE FROM lesson_pages WHERE package_id=?', [packageId]);
    for (let n = 1; n <= 6; n += 1) { const type = n === 3 ? 'quiz' : 'content'; await conn.query('INSERT INTO lesson_pages (package_id,order_no,type,markdown,image_refs) VALUES (?,?,?,?,?)', [packageId, n, type, type === 'quiz' ? null : `# บทเรียน ${n}\nเนื้อหาตัวอย่าง`, JSON.stringify([])]); if (type === 'quiz') { const [page] = await conn.query('SELECT id FROM lesson_pages WHERE package_id=? AND order_no=?', [packageId, n]); for (let q = 1; q <= 3; q += 1) await conn.query("INSERT INTO lesson_quiz_questions (page_id,order_no,type,question,options,correct_answers,feedback) VALUES (?,?,'single',?,?,?,?)", [page.id, q, `คำถามตัวอย่างข้อ ${q}`, JSON.stringify(['ใช่', 'ไม่ใช่']), JSON.stringify(['ใช่']), 'คำตอบที่ถูกต้องคือ ใช่']); } }
    // A section has one learning binding. Keep the book on a different
    // section so repeated seeds cannot create an impossible dual binding.
    if (section?.id) await conn.query('UPDATE sections SET lesson_package_id=? WHERE id=?', [packageId, section.id]);
    let [bookSection] = await conn.query('SELECT id FROM sections WHERE course_id=? AND id<>? AND lesson_package_id IS NULL ORDER BY order_no, id LIMIT 1', [course.id, section?.id || 0]);
    if (!bookSection) {
      const [last] = await conn.query('SELECT COALESCE(MAX(order_no),0) AS orderNo FROM sections WHERE course_id=?', [course.id]);
      const result = await conn.query("INSERT INTO sections (course_id,title,order_no,section_type,is_active,is_public) VALUES (?,? ,?,'resource',1,0)", [course.id, 'หนังสือประกอบหลักสูตร', Number(last?.orderNo || 0) + 1]);
      bookSection = { id: result.insertId };
    }
    await conn.query('UPDATE sections SET book_id=? WHERE id=?', [bookId, bookSection.id]);
    console.log('Phase 6 books seed complete.');
  } finally { conn.release(); await pool.end(); }
}
main().catch((error) => { console.error(error.message); process.exit(1); });

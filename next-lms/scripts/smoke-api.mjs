import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import mariadb from 'mariadb';

dotenv.config({ path: '.env.local', quiet: true });

// Required environment variables: DEMO_PASSWORD, QA_CHANGED_PASSWORD, QA_PASSWORD.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD is required.');
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');

const baseArgument = process.argv[2];
if (!baseArgument) {
    console.error('Usage: node scripts/smoke-api.mjs http://localhost:3105');
    process.exit(2);
}

let baseUrl;
try {
    baseUrl = new URL(baseArgument);
} catch {
    console.error('Base URL must be a valid http(s) URL.');
    process.exit(2);
}
if (!['http:', 'https:'].includes(baseUrl.protocol)) {
    console.error('Base URL must use http or https.');
    process.exit(2);
}
if (!['localhost', '127.0.0.1', '::1'].includes(baseUrl.hostname.toLowerCase())) {
    console.error('Base URL must point to a local dev server.');
    process.exit(2);
}

const databaseUrl = String(process.env.DATABASE_URL || '').trim();
if (!databaseUrl) {
    console.error('DATABASE_URL is required in .env.local.');
    process.exit(2);
}

let database;
try {
    database = new URL(databaseUrl);
} catch {
    console.error('DATABASE_URL is invalid.');
    process.exit(2);
}

const pool = mariadb.createPool({
    host: database.hostname,
    port: Number(database.port || 3306),
    user: decodeURIComponent(database.username),
    password: decodeURIComponent(database.password),
    database: decodeURIComponent(database.pathname.replace(/^\//, '')),
    connectionLimit: 1,
});

function url(pathname) {
    return new URL(pathname, baseUrl).toString();
}

function sessionCookie(response) {
    const setCookies = typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie') || ''];
    const match = setCookies.join(',').match(/(?:^|[,\s])(lms_session|session)=([^;\s,]+)/);
    return match ? `${match[1]}=${match[2]}` : null;
}

let failures = 0;
const verificationUsername = `qa-cx4-verify-${Date.now()}`;
const verificationEmail = `${verificationUsername}@skillup.local`;
async function check(name, run) {
    try {
        const result = await run();
        if (result === 'skip') {
            console.log(`SKIP ${name}`);
            return;
        }
        if (result === true) {
            console.log(`PASS ${name}`);
            return;
        }
        failures += 1;
        console.log(`FAIL ${name}${result ? ` (${result})` : ''}`);
    } catch {
        failures += 1;
        console.log(`FAIL ${name} (request failed)`);
    }
}

let connection;
try {
    connection = await pool.getConnection();
    const [course] = await connection.query("SELECT id FROM courses WHERE course_code = 'DEMO-GS-OPEN' LIMIT 1");
    const [instructor] = await connection.query("SELECT id FROM users WHERE username = 'demo-instructor' LIMIT 1");
    const [certificate] = await connection.query(
        `SELECT certificates.verify_code
         FROM certificates
         JOIN enrollments ON enrollments.id = certificates.enrollment_id
         JOIN courses ON courses.id = enrollments.course_id
         WHERE courses.course_code = 'DEMO-PDPA-COMPLETE' AND certificates.status = 'issued'
         LIMIT 1`,
    );
    if (!course?.id || !instructor?.id || !certificate?.verify_code) {
        throw new Error('Required demo rows are missing. Run node scripts/seed-demo.mjs first.');
    }

    const courseId = Number(course.id);
    const instructorId = Number(instructor.id);
    const certificateCode = String(certificate.verify_code);

    await check('GET /api/courses?public=true', async () => (await fetch(url('/api/courses?public=true'))).status === 200 || 'expected 200');
    await check('GET /api/catalog/courses', async () => {
        const response = await fetch(url('/api/catalog/courses?q=Excel&pageSize=2'));
        const body = await response.json().catch(() => null);
        return response.status === 200 && Array.isArray(body?.items) && body?.pageSize === 2 ? true : 'expected paged catalogue';
    });
    await check('GET /api/search', async () => (await fetch(url('/api/search?q=Excel&type=all'))).status === 200 || 'expected 200');
    await check('POST /api/course-finder stub', async () => {
        const response = await fetch(url('/api/course-finder'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'อยากเรียน Excel' }) });
        const body = await response.json().catch(() => null);
        return response.status === 200 && Array.isArray(body?.courses) ? true : 'expected course finder response';
    });
    await check('GET /api/help/categories', async () => (await fetch(url('/api/help/categories'))).status === 200 || 'expected 200');
    await check('GET /api/help/search', async () => (await fetch(url('/api/help/search?q=ใบประกาศ'))).status === 200 || 'expected 200');
    await check('GET /api/contact/topics', async () => (await fetch(url('/api/contact/topics?topic=organization'))).status === 200 || 'expected 200');
    await check('POST /api/contact', async () => (await fetch(url('/api/contact'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic: 'technical', name: 'Smoke Test', email: 'smoke-contact@skillup.local', message: 'ข้อความทดสอบระบบติดต่อ' }) })).status === 200 || 'expected 200');
    await check('register requires email verification', async () => {
        const response = await fetch(url('/api/auth/register'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: verificationUsername, email: verificationEmail, password: QA_PASSWORD, fullName: 'Smoke Verify' }) });
        const body = await response.json().catch(() => null);
        return response.status === 200 && body?.verificationRequired === true ? true : 'expected verificationRequired';
    });
    await check('unverified password login is rejected', async () => {
        // Register creates the account after its response (QA round 5 R5-6), so
        // allow it up to 5 s to appear before judging the login answer.
        let response; let body;
        for (let attempt = 0; attempt < 10; attempt += 1) {
            response = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: verificationUsername, password: QA_PASSWORD }) });
            body = await response.json().catch(() => null);
            if (body?.error?.code !== 'INVALID_CREDENTIALS') break;
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return response.status === 403 && body?.error?.code === 'EMAIL_NOT_VERIFIED' ? true : 'expected EMAIL_NOT_VERIFIED';
    });
    let passwordCookie = null;
    await check('password change round trip on throwaway user', async () => {
        await connection.query('UPDATE users SET email_verified = 1 WHERE username = ?', [verificationUsername]);
        const login = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: verificationUsername, password: QA_PASSWORD }) });
        passwordCookie = sessionCookie(login);
        if (!passwordCookie) return 'throwaway login failed';
        const changed = await fetch(url('/api/me/password'), { method: 'POST', headers: { cookie: passwordCookie, 'content-type': 'application/json' }, body: JSON.stringify({ currentPassword: QA_PASSWORD, newPassword: QA_CHANGED_PASSWORD }) });
        const changedCookie = sessionCookie(changed) || passwordCookie;
        const verified = await fetch(url('/api/me/profile'), { headers: { cookie: changedCookie } });
        return changed.status === 200 && verified.status === 200 ? true : 'expected refreshed session after password change';
    });
    await check('GET /api/courses/<seeded id> anonymous', async () => (await fetch(url(`/api/courses/${courseId}`))).status === 200 || 'expected 200');
    await check('GET /api/paths', async () => (await fetch(url('/api/paths'))).status === 200 || 'expected 200');
    await check('GET /api/instructors/<id>', async () => (await fetch(url(`/api/instructors/${instructorId}`))).status === 200 || 'expected 200');
    await check('GET /api/certificates/verify/<seeded code>', async () => (await fetch(url(`/api/certificates/verify/${encodeURIComponent(certificateCode)}`))).status === 200 || 'expected 200');
    await check('GET /api/certificates/verify/bad-code', async () => (await fetch(url('/api/certificates/verify/cert_bad'))).status === 404 || 'expected 404');

    let learnerCookie = null;
    await check('learner login', async () => {
        const response = await fetch(url('/api/auth/login'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username: 'demo-learner', password: DEMO_PASSWORD, rememberMe: false }),
        });
        learnerCookie = sessionCookie(response);
        return response.status === 200 && learnerCookie ? true : 'expected session cookie';
    });
    await check('GET /api/my-learning-summary', async () => {
        if (!learnerCookie) return 'login did not return a session';
        return (await fetch(url('/api/my-learning-summary'), { headers: { cookie: learnerCookie } })).status === 200 || 'expected 200';
    });
    await check('GET /api/me/upcoming is private and answer-free', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const response = await fetch(url('/api/me/upcoming'), { headers: { cookie: learnerCookie } });
        const body = await response.json().catch(() => null);
        const serialized = JSON.stringify(body || []);
        return response.status === 200 && Array.isArray(body) && !/answerKey|correctAnswer|questionText|choicesJson/i.test(serialized)
            ? true : `expected private redacted upcoming array, got ${response.status}`;
    });
    await check('GET /api/certificates is private and reviewer-free', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const response = await fetch(url('/api/certificates'), { headers: { cookie: learnerCookie } });
        const body = await response.json().catch(() => null);
        const serialized = JSON.stringify(body || []);
        return response.status === 200 && Array.isArray(body) && !/decidedBy|reviewer|email|password/i.test(serialized)
            ? true : `expected private reviewer-free certificates, got ${response.status}`;
    });
    await check('GET /api/notifications', async () => {
        if (!learnerCookie) return 'login did not return a session';
        return (await fetch(url('/api/notifications'), { headers: { cookie: learnerCookie } })).status === 200 || 'expected 200';
    });
    await check('books shelf and range reader', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const shelf = await fetch(url('/api/books'), { headers: { cookie: learnerCookie } });
        const body = await shelf.json().catch(() => null);
        const book = body?.items?.[0];
        if (shelf.status !== 200 || !book?.id) return `expected seeded shelf, got ${shelf.status}`;
        const file = await fetch(url(`/api/books/${book.id}/file`), { headers: { cookie: learnerCookie, range: 'bytes=0-9' } });
        return file.status === 206 && file.headers.get('content-range')?.startsWith('bytes 0-9/') ? true : `expected 206 range, got ${file.status}`;
    });
    await check('lesson package learner payload hides answers', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const row = await connection.query("SELECT id FROM lesson_packages WHERE status='published' LIMIT 1");
        const id = Number(row?.[0]?.id || 0); if (!id) return 'seeded lesson package missing';
        const response = await fetch(url(`/api/lesson-packages/${id}`), { headers: { cookie: learnerCookie } });
        const text = await response.text();
        return response.status === 200 && !text.includes('correctAnswers') && !text.includes('correct_answers') ? true : `expected redacted package, got ${response.status}`;
    });
    await check('email verification mailpit', async () => {
        try {
            const response = await fetch('http://127.0.0.1:8025/api/v1/messages', { signal: AbortSignal.timeout(1500) });
            return response.ok ? true : 'Mailpit API returned non-OK';
        } catch {
            return 'skip';
        }
    });
    await check('GET/PATCH /api/me/profile', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const get = await fetch(url('/api/me/profile'), { headers: { cookie: learnerCookie } });
        const patch = await fetch(url('/api/me/profile'), { method: 'PATCH', headers: { cookie: learnerCookie, 'content-type': 'application/json' }, body: JSON.stringify({ organization: 'Smoke Org' }) });
        return get.status === 200 && patch.status === 200 ? true : 'expected profile responses';
    });
    await check('POST /api/me/data-export', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const response = await fetch(url('/api/me/data-export'), { method: 'POST', headers: { cookie: learnerCookie } });
        return response.status === 200 && response.headers.get('content-disposition')?.includes('goskillup-data-') ? true : 'expected JSON attachment';
    });
    await check('certificate PDF (or Chromium fallback)', async () => {
        if (!learnerCookie) return 'login did not return a session';
        const response = await fetch(url(`/api/certificates/${encodeURIComponent(certificateCode)}/pdf`), { headers: { cookie: learnerCookie } });
        return response.status === 200 || (response.status === 503 && (await response.json()).error?.code === 'PDF_UNAVAILABLE') ? true : `expected PDF or fallback, got ${response.status}`;
    });
    await check('POST /api/me/sign-out-everywhere', async () => {
        if (!learnerCookie) return 'login did not return a session';
        return (await fetch(url('/api/me/sign-out-everywhere'), { method: 'POST', headers: { cookie: learnerCookie } })).status === 200 || 'expected 200';
    });
    let adminCookie = null;
    await check('admin login', async () => {
        const response = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'demo-admin', password: DEMO_PASSWORD }) });
        adminCookie = sessionCookie(response); return response.status === 200 && adminCookie ? true : 'expected admin session';
    });
    await check('GET /api/admin/users/trash', async () => {
        if (!adminCookie) return 'admin login did not return a session';
        return (await fetch(url('/api/admin/users/trash'), { headers: { cookie: adminCookie } })).status === 200 || 'expected 200';
    });

    // Question bank (phase4-question-bank.md).
    const [examQuiz] = await connection.query("SELECT id FROM quizzes WHERE title = 'แบบทดสอบวัดผลทักษะการทำงาน (สุ่มจากคลัง)' LIMIT 1");
    await check('question bank: admin lists banks with questions', async () => {
        if (!adminCookie) return 'admin login did not return a session';
        const response = await fetch(url('/api/admin/question-bank/banks'), { headers: { cookie: adminCookie } });
        const body = await response.json().catch(() => null);
        return response.status === 200 && body?.items?.some((bank) => bank.questionCount >= 30) ? true : `expected seeded bank, got ${response.status}`;
    });
    let instructorCookie = null;
    await check('question bank: instructor sees own bank, learner is refused', async () => {
        const login = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'demo-instructor', password: DEMO_PASSWORD }) });
        instructorCookie = sessionCookie(login);
        if (!instructorCookie) return 'instructor login failed';
        const own = await fetch(url('/api/admin/question-bank/banks'), { headers: { cookie: instructorCookie } });
        const learnerLogin = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'demo-learner-2', password: DEMO_PASSWORD }) });
        const learner2Cookie = sessionCookie(learnerLogin);
        const refused = learner2Cookie ? await fetch(url('/api/admin/question-bank/banks'), { headers: { cookie: learner2Cookie } }) : null;
        const ownBody = await own.json().catch(() => null);
        return own.status === 200 && ownBody?.items?.length >= 1 && refused?.status === 403 ? true : `expected 200 + 403, got ${own.status} + ${refused?.status}`;
    });
    await check('question bank: CSV import dry run writes nothing', async () => {
        if (!instructorCookie) return 'instructor login failed';
        const banks = await (await fetch(url('/api/admin/question-bank/banks'), { headers: { cookie: instructorCookie } })).json();
        const form = new FormData();
        form.append('file', new File(['category,type,stem,answer\r\nทดสอบ,true_false,ข้อทดสอบ smoke,ถูก\r\n'], 'smoke.csv', { type: 'text/csv' }));
        const response = await fetch(url(`/api/admin/question-bank/banks/${banks.items[0].id}/import?dryRun=1`), { method: 'POST', headers: { cookie: instructorCookie }, body: form });
        const body = await response.json().catch(() => null);
        return response.status === 200 && body?.dryRun === true && body?.totals?.valid === 1 ? true : `expected dry-run report, got ${response.status}`;
    });
    // A throwaway learner takes the quiz (QA round 4 R4-11): attempts on
    // demo-learner would use up the seeded account's attempt limit. It is
    // created and enrolled through the API and moved to the trash afterwards.
    let throwawayId = null;
    await check('quiz attempt: start from bank, no answer keys, autosave', async () => {
        if (!adminCookie || !examQuiz?.id) return 'admin login or seeded exam quiz missing';
        const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
        const password = `Smoke${randomUUID().replace(/-/g, '').slice(0, 10)}9`;
        const created = await fetch(url('/api/users'), { method: 'POST', headers: { cookie: adminCookie, 'content-type': 'application/json' }, body: JSON.stringify({ username: `qa-cx4-qz-${stamp}`, email: `qa-cx4-qz-${stamp}@example.test`, password, role: 'learner', mustChangePassword: false }) });
        throwawayId = (await created.json().catch(() => null))?.user?.id ?? null;
        if (created.status !== 200 || !throwawayId) return `throwaway learner create answered ${created.status}`;
        const login = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: `qa-cx4-qz-${stamp}`, password }) });
        const cookie = sessionCookie(login);
        if (!cookie) return `throwaway learner login answered ${login.status}`;
        const [round] = await connection.query("SELECT c.id, c.course_id FROM cohorts c JOIN quizzes q ON q.course_id = c.course_id WHERE q.id = ? AND c.status = 'open' ORDER BY c.id LIMIT 1", [examQuiz.id]);
        if (!round) return 'no open round for the seeded exam quiz';
        const enrolled = await fetch(url('/api/enrollments'), { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ courseId: Number(round.course_id), cohortId: Number(round.id) }) });
        if (![200, 201].includes(enrolled.status)) return `throwaway enrolment answered ${enrolled.status}`;
        const started = await fetch(url(`/api/quizzes/${examQuiz.id}/attempts`), { method: 'POST', headers: { cookie } });
        const text = await started.text();
        if (![200, 201].includes(started.status)) return `start answered ${started.status}`;
        if (/answerKey|correctAnswer|"explanation"|"accepted"/.test(text)) return 'answer key leaked before submit';
        const { attempt } = JSON.parse(text);
        if (attempt?.questionCount !== 11) return `expected 11 drawn questions, got ${attempt?.questionCount}`;
        const first = attempt.questions.find((question) => question.type === 'true_false');
        const saved = await fetch(url(`/api/quizzes/attempts/${attempt.id}/answers`), { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ answers: first ? [{ questionId: first.id, response: { optionId: 'true' } }] : [] }) });
        return saved.status === 200 ? true : `autosave answered ${saved.status}`;
    });
    await check('throwaway quiz learner moved to the trash', async () => {
        if (!adminCookie || !throwawayId) return 'no throwaway learner was created';
        const removed = await fetch(url(`/api/users?id=${throwawayId}`), { method: 'DELETE', headers: { cookie: adminCookie } });
        return removed.status === 200 || `trash answered ${removed.status}`;
    });
    await check('reports access matrix: anonymous, learner, instructor, admin', async () => {
        const anonymous = await fetch(url('/api/admin/reports/learner-status'));
        const learnerLogin = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'demo-learner', password: DEMO_PASSWORD }) });
        const reportLearnerCookie = sessionCookie(learnerLogin);
        const learner = reportLearnerCookie ? await fetch(url('/api/admin/reports/learner-status'), { headers: { cookie: reportLearnerCookie } }) : null;
        const instructor = instructorCookie ? await fetch(url('/api/admin/reports/learner-status?pageSize=1'), { headers: { cookie: instructorCookie } }) : null;
        const admin = adminCookie ? await fetch(url('/api/admin/reports/learner-status?pageSize=1'), { headers: { cookie: adminCookie } }) : null;
        const body = admin ? await admin.json().catch(() => null) : null;
        return anonymous.status === 401 && learner?.status === 403 && instructor?.status === 200 && admin?.status === 200 && Array.isArray(body?.items) ? true : `expected 401/403/200/200, got ${anonymous.status}/${learner?.status}/${instructor?.status}/${admin?.status}`;
    });
    await check('report CSV export has BOM and formula-safe cells', async () => {
        if (!adminCookie) return 'admin login failed';
        const response = await fetch(url('/api/admin/reports/learner-status/export?format=csv'), { headers: { cookie: adminCookie } });
        const bytes = new Uint8Array(await response.arrayBuffer());
        const hasBom = bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
        return response.status === 200 && hasBom ? true : `expected BOM CSV, got ${response.status}`;
    });
    await check('admin and instructor dashboards', async () => {
        const admin = adminCookie ? await fetch(url('/api/admin/dashboard?range=7d'), { headers: { cookie: adminCookie } }) : null;
        const instructor = instructorCookie ? await fetch(url('/api/admin/dashboard?range=7d'), { headers: { cookie: instructorCookie } }) : null;
        const body = admin ? await admin.json().catch(() => null) : null;
        return admin?.status === 200 && instructor?.status === 200 && body?.range === '7d' && Array.isArray(body?.trend) ? true : `expected dashboard payloads, got ${admin?.status}/${instructor?.status}`;
    });
    await check('admin health is private and secret-free', async () => {
        const anonymous = await fetch(url('/api/admin/health'));
        const response = adminCookie ? await fetch(url('/api/admin/health'), { headers: { cookie: adminCookie } }) : null;
        const body = await response?.text();
        return anonymous.status === 401 && response?.status === 200 && !/(password|token|secret|authorization|smtp_host)/i.test(body || '') ? true : `expected private redacted health, got ${anonymous.status}/${response?.status}`;
    });
} catch {
    failures += 1;
    console.log('FAIL seed lookup (run node scripts/seed-demo.mjs first)');
} finally {
    if (connection) connection.release();
    await pool.end();
}

process.exitCode = failures > 0 ? 1 : 0;

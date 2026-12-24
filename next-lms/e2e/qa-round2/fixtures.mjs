// Required environment variables: QA_PASSWORD.
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 2 fixtures: throwaway verified learners (register through the API, then mark the
 * e-mail verified in the LOCAL DB so no Mailpit round trip is needed). All are qa-r2-* users.
 */
import { req, login, randIp, uniq } from './lib.mjs';
import { withDb } from './db.mjs';

export const QA_PW = QA_PASSWORD;
export const createdUsers = [];

export async function makeLearner(prefix = 'u') {
    const email = `qa-r2-${prefix}-${uniq()}@example.test`;
    const r = await req('/api/auth/register', { method: 'POST', headers: { 'x-forwarded-for': randIp() }, body: { email, password: QA_PW, fullName: `คิวเอ ${prefix}` } });
    if (r.status !== 200) throw new Error(`register failed ${r.status} ${r.text.slice(0, 200)}`);
    const row = await withDb(async (c) => {
        await c.query('UPDATE users SET email_verified = 1 WHERE email = ?', [email]);
        return (await c.query('SELECT id, username FROM users WHERE email = ?', [email]))[0];
    });
    const l = await login(row.username, QA_PW);
    if (!l.cookie) throw new Error(`login failed ${l.status}`);
    const u = { id: row.id, username: row.username, email, cookie: l.cookie };
    createdUsers.push(`${u.id}:${u.username}`);
    return u;
}

export async function enrol(cookie, courseId, cohortId) {
    return req('/api/enrollments', { method: 'POST', cookie, body: { courseId, cohortId } });
}

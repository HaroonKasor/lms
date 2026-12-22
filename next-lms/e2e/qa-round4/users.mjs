/*
 * QA round 4/5 user fixtures: qa-<QA_TAG>-* throwaway accounts (QA_TAG env, default r4) (register + mark verified in the LOCAL DB).
 * makeR4Instructor promotes a qa-r4 learner to INSTRUCTOR in the DB (owns nothing).
 */
import { req, login, randIp, uniq } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, QA_PW } from '../qa-round2/fixtures.mjs';

export const TAG = process.env.QA_TAG || 'r4';

export async function makeR4Learner(prefix = 'u') {
    const email = `qa-${TAG}-${prefix}-${uniq()}@example.test`;
    const r = await req('/api/auth/register', { method: 'POST', headers: { 'x-forwarded-for': randIp() }, body: { email, password: QA_PW, fullName: `คิวเอสี่ ${prefix}` } });
    if (r.status !== 200) throw new Error(`register failed ${r.status} ${r.text.slice(0, 200)}`);
    let row = null;
    for (let i = 0; i < 20 && !row; i += 1) {
        row = await withDb(async (c) => { await c.query('UPDATE users SET email_verified = 1 WHERE email = ?', [email]); return (await c.query('SELECT id, username FROM users WHERE email = ?', [email]))[0]; });
        if (!row) await new Promise((ok) => setTimeout(ok, 250));
    }
    const l = await login(row.username, QA_PW);
    if (!l.cookie) throw new Error(`login failed ${l.status}`);
    createdUsers.push(`${row.id}:${row.username}`);
    return { id: row.id, username: row.username, email, cookie: l.cookie };
}
export async function makeR4Instructor(prefix = 'instr') {
    const u = await makeR4Learner(prefix);
    await withDb((c) => c.query("UPDATE user_roles SET role_id=(SELECT id FROM roles WHERE code='INSTRUCTOR') WHERE user_id=?", [u.id]));
    u.cookie = (await login(u.username, QA_PW)).cookie;
    return u;
}

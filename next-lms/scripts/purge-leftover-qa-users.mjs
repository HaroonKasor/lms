import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { createSessionToken } from '../src/lib/session.js';

dotenv.config({ path: '.env.local', quiet: true });
const base = new URL(process.argv[2] || 'http://localhost:3000');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('This maintenance script only targets a local server.');
const db = new URL(String(process.env.DATABASE_URL || ''));
const pool = mariadb.createPool({ host: db.hostname, port: Number(db.port || 3306), user: decodeURIComponent(db.username), password: decodeURIComponent(db.password), database: decodeURIComponent(db.pathname.slice(1)), connectionLimit: 1 });
let connection;
try {
    connection = await pool.getConnection();
    const admins = await connection.query("SELECT id, token_version FROM users WHERE username = 'demo-admin' LIMIT 1");
    const admin = admins[0];
    if (!admin) throw new Error('The demo admin is required; run seed-demo first.');
    const token = await createSessionToken({ uid: Number(admin.id), role: 'admin', tv: Number(admin.token_version || 0), rm: 0 }, { ttlSeconds: 300 });
    const users = await connection.query("SELECT id, username, email, deleted_at FROM users WHERE username IN ('qa-import-20261113-a', 'qa-import-20261113-b') AND purged_at IS NULL");
    let trashed = 0; let purged = 0;
    for (const user of users) {
        if (!user.deleted_at) {
            const removed = await fetch(new URL(`/api/admin/users/${Number(user.id)}`, base), { method: 'DELETE', headers: { cookie: `lms_session=${token}` } });
            if (!removed.ok) throw new Error(`Could not trash ${user.username}: ${removed.status}`);
            trashed += 1;
        }
        const result = await fetch(new URL(`/api/admin/users/${Number(user.id)}/purge-now`, base), { method: 'POST', headers: { cookie: `lms_session=${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ confirmText: user.email }) });
        if (!result.ok) {
            const state = await connection.query('SELECT purged_at FROM users WHERE id = ?', [user.id]);
            throw new Error(`Could not purge ${user.username}: ${result.status} purgedAt=${state[0]?.purged_at || 'null'} ${await result.text()}`);
        }
        purged += 1;
    }
    console.log(`QA import cleanup complete: trashed=${trashed} purged=${purged}`);
} finally { if (connection) connection.release(); await pool.end(); }

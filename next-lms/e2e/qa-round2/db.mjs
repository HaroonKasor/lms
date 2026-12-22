/*
 * QA round 2 helper: run read/write SQL against the LOCAL dev DB only.
 * Usage (from next-lms/): node e2e/qa-round2/db.mjs "SELECT ..." [json-params]
 * Loads .env.local without printing it; refuses non-localhost databases.
 */
import dotenv from 'dotenv';
import mariadb from 'mariadb';

dotenv.config({ path: '.env.local', quiet: true });
const url = new URL(String(process.env.DATABASE_URL || ''));
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('refusing non-local DB');
export async function withDb(fn) {
    const conn = await mariadb.createConnection({
        host: url.hostname, port: Number(url.port || 3306),
        user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
        database: decodeURIComponent(url.pathname.slice(1)), bigIntAsNumber: true, dateStrings: true,
    });
    try { return await fn(conn); } finally { await conn.end(); }
}
if (process.argv[1] && process.argv[1].endsWith('db.mjs') && process.argv[2]) {
    const rows = await withDb((c) => c.query(process.argv[2], process.argv[3] ? JSON.parse(process.argv[3]) : []));
    console.log(JSON.stringify(rows, (k, v) => (typeof v === 'bigint' ? Number(v) : v), 0));
}

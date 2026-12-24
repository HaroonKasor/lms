import fs from 'node:fs';
import dotenv from 'dotenv';
import mariadb from 'mariadb';
const env = dotenv.parse(fs.readFileSync('D:/R7G/goskillup/next-lms/.env.local'));
const u = new URL(env.DATABASE_URL);
const t0 = Date.now();
try {
  const c = await mariadb.createConnection({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectTimeout: 8000 });
  const rows = await c.query("SELECT id, user, command, time, state, LEFT(info,100) info FROM information_schema.PROCESSLIST WHERE db=DATABASE() ORDER BY time DESC LIMIT 12");
  const n = await c.query("SELECT COUNT(*) n FROM information_schema.PROCESSLIST");
  const mx = await c.query("SHOW VARIABLES LIKE 'max_connections'");
  console.log(JSON.stringify({ ms: Date.now() - t0, total: Number(n[0].n), max: mx[0].Value, rows: rows.map((r) => ({ ...r, id: Number(r.id), time: Number(r.time) })) }, null, 0));
  await c.end();
} catch (e) { console.log('DB ERROR', e.code, e.message.slice(0, 200), Date.now() - t0, 'ms'); }

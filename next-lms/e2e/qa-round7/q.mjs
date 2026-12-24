// Ad-hoc SQL runner for QA round 7: node e2e/qa-round7/q.mjs "SELECT ..."  (local DB only; prints rows as JSON)
import './env.mjs';
import { sql } from '../phase7/lib/core.mjs';
const rows = await sql(process.argv[2]);
console.log(JSON.stringify(rows, (k, v) => (typeof v === 'bigint' ? Number(v) : v), 0));

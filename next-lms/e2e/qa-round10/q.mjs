// Ad-hoc SQL runner for QA round 10 (local DB only): node e2e/qa-round10/q.mjs "SELECT ..."
import { sql } from '../phase7/lib/core.mjs';
const rows = await sql(process.argv[2], process.argv.slice(3));
console.log(JSON.stringify(rows, (k, v) => (typeof v === 'bigint' ? Number(v) : v), 0));

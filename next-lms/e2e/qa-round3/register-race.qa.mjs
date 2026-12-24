// Required environment variables: QA_PASSWORD.
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 3 re-check of round-2 F2/F3: register timing (new vs existing e-mail) and 5 concurrent
 * registrations (all must succeed, each with a verification token).
 * Run from next-lms/: node e2e/qa-round3/register-race.qa.mjs   (creates qa-r2-par* users)
 */
import { check, summary, req, randIp, uniq, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
const t = uniq();
const reg = (email) => req('/api/auth/register', { method: 'POST', headers: { 'x-forwarded-for': randIp() }, body: { email, password: QA_PASSWORD, fullName: 'คิวเอ พาร์' } });
const [existing] = await withDb(async (c) => (await c.query("SELECT email FROM users WHERE username='demo-learner-2'")).map((r) => r.email));
const tn = []; const te = [];
for (let i = 0; i < 4; i += 1) { tn.push((await reg(`qa-r2-tm${i}-${t}@example.test`)).ms); te.push((await reg(existing)).ms); }
const med = (a) => [...a].sort((x, y) => x - y)[2];
check('register timing new vs existing within 1.5x', Math.max(med(tn), med(te)) <= 1.5 * Math.min(med(tn), med(te)) + 100, `new=${tn.join(',')} existing=${te.join(',')}`);
const emails = Array.from({ length: 5 }, (_, i) => `qa-r2-par${i}-${t}@example.test`);
const res = await Promise.all(emails.map((e) => reg(e)));
await sleep(4000); // tokens are issued after the response (timing parity)
const tokens = await withDb((c) => c.query('SELECT u.email, (SELECT COUNT(*) FROM email_verification_tokens v WHERE v.user_id=u.id) n FROM users u WHERE u.email IN (?)', [emails]));
check('5 concurrent registers all 200', res.every((r) => r.status === 200), res.map((r) => r.status).join(','));
check('each concurrent account has a verification token', tokens.length === 5 && tokens.every((r) => Number(r.n) >= 1), JSON.stringify(tokens.map((r) => Number(r.n))));
process.exit(summary() ? 1 : 0);

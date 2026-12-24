// Required environment variables: QA_PASSWORD.
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 2: CSV user import (admin-only, importId binding to the creating admin, encodings,
 * formula injection, duplicate/race confirm). Run from next-lms/ (dev server + Mailpit):
 *   node e2e/qa-round2/user-import.qa.mjs
 * Uses at most 6 previews and 3 confirms of demo-admin's 10/5 per 10 min budget.
 * Creates qa-r2-imp-* users (one of them an ADMIN used to test importId binding; it is trashed at the end).
 */
import { BASE, check, note, summary, req, session, errCode, mailFor, linksIn, randIp, login, uniq } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, createdUsers } from './fixtures.mjs';

const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const L = await makeLearner('impl');
const t = uniq();
const created = [];

async function preview(cookie, body, name = 'users.csv') {
    const fd = new FormData();
    fd.append('file', new Blob([body], { type: 'text/csv' }), name);
    const r = await fetch(`${BASE}/api/admin/users/import/preview`, { method: 'POST', headers: { cookie }, body: fd });
    const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { /* */ }
    return { status: r.status, data, text };
}

// access
for (const [label, cookie] of [['anonymous', undefined], ['learner', L.cookie], ['instructor', instr]]) {
    const tpl = await req('/api/admin/users/import/template', { cookie, json: false });
    const pv = await preview(cookie || '', 'username,full_name,email\n');
    check(`${label}: template + preview refused`, [401, 403].includes(tpl.status) && [401, 403].includes(pv.status), `${tpl.status}/${pv.status}`);
}
const tpl = await req('/api/admin/users/import/template', { cookie: admin, json: false });
check('template is BOM CSV', tpl.status === 200 && tpl.buf[0] === 0xef && tpl.buf[1] === 0xbb, `${tpl.status} ${tpl.headers.get('content-type')}`);

// one preview with everything: good rows, an admin row, formula cells, duplicates, unknown role/group, existing user
const adminUser = `qa-r2-imp-adm-${t}`;
const rows = [
    'username,full_name,email,role,group',
    `qa-r2-imp-a-${t},"=HYPERLINK(""http://evil"",""x"")",qa-r2-imp-a-${t}@example.test,ผู้เรียน,Learner`,
    `${adminUser},แอดมิน คิวเอ,${adminUser}@example.test,admin,`,
    `qa-r2-imp-dup-${t},ซ้ำ,qa-r2-imp-dup-${t}@example.test,,`,
    `qa-r2-imp-dup-${t},ซ้ำสอง,other-${t}@example.test,,`,
    `qa-r2-imp-r-${t},บทบาทผิด,qa-r2-imp-r-${t}@example.test,superuser,`,
    `qa-r2-imp-g-${t},กลุ่มผิด,qa-r2-imp-g-${t}@example.test,learner,NoSuchGroup`,
    `demo-admin,ชนซ้ำ,qa-r2-imp-x-${t}@example.test,learner,`,
    `qa-r2-imp-e-${t},"multi
line ""quoted"", name",not-an-email,learner,`,
    `qa-r2-imp-p-${t},+SUM(1),qa-r2-imp-p-${t}@example.test,learner,`,
].join('\r\n');
const p1 = await preview(admin, `﻿${rows}`);
const byLine = Object.fromEntries((p1.data?.rows || []).map((r) => [r.username + (r.line > 4 ? `#${r.line}` : ''), r]));
check('preview 200 with importId', p1.status === 200 && !!p1.data?.importId, `${p1.status} ${errCode(p1)} totals=${JSON.stringify(p1.data?.totals)}`);
const codes = (p1.data?.rows || []).map((r) => `${r.line}:${r.status}:${(r.messages || []).map((m) => m.code).join('+')}`);
note('preview row statuses', codes.join(' '));
const has = (code) => (p1.data?.rows || []).some((r) => (r.messages || []).some((m) => m.code === code));
for (const c of ['DUPLICATE_USERNAME_IN_FILE', 'INVALID_ROLE', 'UNKNOWN_GROUP', 'DUPLICATE_USERNAME', 'INVALID_EMAIL']) check(`preview flags ${c}`, has(c), codes.join(' '));
check('formula cells produce a warning', (p1.data?.rows || []).filter((r) => (r.messages || []).some((m) => /FORMULA/i.test(m.code))).length >= 2, codes.join(' '));
check('preview response has no password/token keys', !/"(password\w*|token\w*|resetUrl)"\s*:/i.test(p1.text), (p1.text.match(/"(password\w*|token\w*|resetUrl)"/i) || ['clean'])[0]);
const importId = p1.data?.importId;
const errCsv = await req(`/api/admin/users/import/${importId}/errors.csv`, { cookie: admin, json: false });
const unsafe = errCsv.text.split(/\r?\n/).flatMap((l) => l.split(',')).filter((c) => /^"?[=+@-]/.test(c));
check('errors.csv neutralises formula cells', errCsv.status === 200 && unsafe.length === 0, `${errCsv.status} unsafe=${unsafe.slice(0, 2).join('|')}`);
for (const [label, cookie] of [['learner', L.cookie], ['instructor', instr]]) {
    const r = await req(`/api/admin/users/import/${importId}/confirm`, { method: 'POST', cookie, body: { sendInvitations: false } });
    check(`${label} confirm refused`, [401, 403, 404].includes(r.status), `${r.status}`);
}
for (const bad of ['../preview', 'x'.repeat(300), '%00', 'nonexistent']) {
    const r = await req(`/api/admin/users/import/${encodeURIComponent(bad)}/errors.csv`, { cookie: admin, json: false });
    check(`errors.csv bad importId ${bad.slice(0, 10)} -> 4xx`, r.status >= 400 && r.status < 500, `${r.status}`);
}
const typeBad = await req(`/api/admin/users/import/${importId}/confirm`, { method: 'POST', cookie: admin, body: { sendInvitations: 'false' } });
check('confirm sendInvitations "false" -> 400 (no coercion)', typeBad.status === 400, `${typeBad.status} ${errCode(typeBad)}`);
const before = (await withDb((c) => c.query("SELECT COUNT(*) n FROM users WHERE username LIKE ?", [`qa-r2-imp-%-${t}`])))[0].n;
const since = Date.now() - 2000;
const conf = await Promise.all(Array.from({ length: 3 }, () => req(`/api/admin/users/import/${importId}/confirm`, { method: 'POST', cookie: admin, body: { sendInvitations: true } })));
const afterN = (await withDb((c) => c.query("SELECT COUNT(*) n FROM users WHERE username LIKE ?", [`qa-r2-imp-%-${t}`])))[0].n;
const s = conf.map((r) => `${r.status}${errCode(r) ? `:${errCode(r)}` : ''}`);
check('parallel x3 confirm -> exactly one 200, rest 409 ALREADY_IMPORTED', s.filter((x) => x === '200').length === 1 && s.filter((x) => x.includes('ALREADY_IMPORTED')).length === 2, `${s.join(',')} users ${before}->${afterN}`);
const sum = conf.find((r) => r.status === 200)?.data;
note('confirm summary', JSON.stringify(sum).slice(0, 200));
check('confirm response has no reset URLs/tokens', !conf.some((r) => /reset-password\?token|"token"/.test(r.text)), 'checked');
const imported = await withDb((c) => c.query("SELECT id, username, email_verified v, password_hash IS NOT NULL h FROM users WHERE username LIKE ?", [`qa-r2-imp-%-${t}`]));
imported.forEach((u) => created.push(`${u.id}:${u.username}`));
const fRow = imported.find((u) => u.username === `qa-r2-imp-a-${t}`);
const fName = fRow ? (await withDb((c) => c.query('SELECT first_name, last_name FROM user_profiles WHERE user_id=?', [fRow.id]).catch(() => [])))[0] : null;
note('formula full_name stored as', JSON.stringify(fName));
const noPw = await login(`qa-r2-imp-a-${t}`, QA_PASSWORD);
check('imported user has no usable password', !noPw.cookie, `${noPw.status} ${errCode(noPw)}`);

// importId binding: second admin (imported) cannot use admin 1's import
const mails = await mailFor(`${adminUser}@example.test`, { since });
const link = mails.flatMap(linksIn).find((l) => l.includes('reset-password?token='));
check('invitation mail for imported admin arrives', !!link, link ? new URL(link).origin : 'none');
if (link) {
    const token = new URL(link).searchParams.get('token');
    const rs = await req('/api/auth/reset-password', { method: 'POST', headers: { 'x-forwarded-for': randIp() }, body: { token, password: QA_PASSWORD, confirmPassword: QA_PASSWORD } });
    const a2 = (await login(adminUser, QA_PASSWORD)).cookie;
    check('imported admin can set password and log in', rs.status === 200 && !!a2, `${rs.status}`);
    const p2 = await preview(admin, `username,full_name,email\nqa-r2-imp-z-${t},ซี,qa-r2-imp-z-${t}@example.test\n`);
    const foreign = await req(`/api/admin/users/import/${p2.data?.importId}/confirm`, { method: 'POST', cookie: a2, body: { sendInvitations: false } });
    const foreignErr = await req(`/api/admin/users/import/${p2.data?.importId}/errors.csv`, { cookie: a2, json: false });
    check('other admin cannot confirm / read someone else importId', [403, 404].includes(foreign.status) && [403, 404].includes(foreignErr.status), `${foreign.status} ${errCode(foreign)} / ${foreignErr.status}`);
    // tidy: admin 1 moves the imported admin to the trash
    const me2 = await withDb((c) => c.query('SELECT id FROM users WHERE username=?', [adminUser]));
    const del = await req(`/api/admin/users/${me2[0].id}`, { method: 'DELETE', cookie: admin });
    note('trash imported admin', `${del.status}`);
}

// encodings & limits (preview budget: 4 more)
const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('username,full_name,email\nqa,คิว,q@example.test\n', 'utf16le')]);
const r16 = await preview(admin, utf16);
check('UTF-16 -> 400 INVALID_ENCODING/INVALID_FILE', r16.status === 400 && ['INVALID_ENCODING', 'INVALID_FILE'].includes(errCode(r16)), `${r16.status} ${errCode(r16)}`);
const latin = Buffer.from('username,full_name,email\nqa-l,caf\xe9,ql@example.test\n', 'latin1');
const rl = await preview(admin, latin);
check('latin-1 -> INVALID_ENCODING', rl.status === 400 && errCode(rl) === 'INVALID_ENCODING', `${rl.status} ${errCode(rl)}`);
const unk = await preview(admin, `username,full_name,email,nickname\nqa-r2-imp-u-${t},ยู,qa-r2-imp-u-${t}@example.test,nick\n`);
check('unknown header is a warning, row stays READY', unk.status === 200 && unk.data?.rows?.[0]?.status === 'READY', `${unk.status} ${JSON.stringify(unk.data?.rows?.[0]?.status)} ${(unk.data?.rows?.[0]?.messages || []).map((m) => m.code)}`);
const big = `username,full_name,email\n${'x,y,z@example.test\n'.repeat(130000)}`;
const rbig = await preview(admin, big);
check('> 2 MiB -> 413 FILE_TOO_LARGE', rbig.status === 413, `${rbig.status} ${errCode(rbig)} bytes=${big.length}`);
const many = `username,full_name,email\n${Array.from({ length: 2001 }, (_, i) => `u${i},n,u${i}@example.test`).join('\n')}\n`;
const rmany = await preview(admin, many);
check('2001 rows -> TOO_MANY_ROWS', rmany.status === 400 && errCode(rmany) === 'TOO_MANY_ROWS', `${rmany.status} ${errCode(rmany)}`);

console.log('\nCreated:', [...created, ...createdUsers].join(' | '));
process.exit(summary() ? 1 : 0);

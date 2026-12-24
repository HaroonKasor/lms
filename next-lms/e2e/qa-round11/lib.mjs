/*
 * QA round 11 helpers. Fixtures are created directly in the local DB with the
 * prefix qa-r11- (users) / QA-R11- (courses, media, assessments) and tracked in a
 * scratchpad state file so cleanup.mjs can purge them. Talks only to QA_BASE
 * (default http://localhost:3005). Never prints passwords, cookies or tokens.
 * Run from the next-lms directory: node e2e/qa-round11/<script>.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { sql, one, errCode, cookieFrom, envValue } from '../phase7/lib/core.mjs';

export { sql, one, errCode };
export const BASE = process.env.QA_BASE || 'http://localhost:3005';
if (/:(3000|3001)\b/.test(BASE)) throw new Error('refusing ports 3000/3001');
export const OUT = 'C:/Users/Haroon/AppData/Local/Temp/claude/s/324780344305/scratchpad/qa-r11';
fs.mkdirSync(OUT, { recursive: true });
export const ORG = 8;
const ROLE_IDS = { ADMIN: 36, INSTRUCTOR: 37, LEARNER: 38 };

/* --------------------------------------------------------- shared state */
const STATE = path.join(OUT, 'state.json');
const SECRET = path.join(OUT, 'secret.json');
function loadJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
export const state = loadJson(STATE, { run: `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`, seq: 0, users: [], courses: [], mediaCourses: [], mediaItems: [], assessments: [], files: [], tokens: [] });
export function saveState() { fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); }
saveState();
const secret = loadJson(SECRET, null) || { pw: `Qa8-${crypto.randomBytes(9).toString('base64url')}!x` , pw2: `Qa8-${crypto.randomBytes(9).toString('base64url')}!y` };
fs.writeFileSync(SECRET, JSON.stringify(secret), { mode: 0o600 });
export const PW = secret.pw;
export const PW2 = secret.pw2;
const next = () => { state.seq += 1; saveState(); return state.seq; };
export const RUN = state.run;
export const TAG = `QA-R11-${RUN.toUpperCase()}`;

/* -------------------------------------------------------------- HTTP */
let ipSeq = crypto.randomInt(0, 90);
// 203.0.113.100-189 rotate; 190-199 are reserved for single-network tests.
export const ip = () => { ipSeq = (ipSeq + 1) % 4000; return `10.111.${1 + Math.floor(ipSeq / 200)}.${1 + (ipSeq % 200)}`; };
export async function req(p, { method = 'GET', cookie, body, headers = {}, raw, xff, timeoutMs = 60000 } = {}) {
    const h = { 'x-forwarded-for': xff || ip(), ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); if (!h['content-type']) h['content-type'] = 'application/json'; }
    const t0 = performance.now();
    const ctl = AbortSignal.timeout(timeoutMs);
    let res;
    try { res = await fetch(BASE + p, { method, headers: h, body: payload, redirect: 'manual', signal: ctl }); } catch (e) { return { status: 0, text: String(e.name), data: null, ms: performance.now() - t0, headers: new Headers(), setCookie: [] }; }
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let data = null; try { data = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, data, text, buf, headers: res.headers, ms: performance.now() - t0, setCookie: res.headers.getSetCookie?.() || [] };
}
export async function login(username, password = PW, opts = {}) {
    const r = await req('/api/auth/login', { method: 'POST', body: { username, password }, ...opts });
    return { ...r, cookie: cookieFrom(r.setCookie) };
}
/** Short, safe excerpt of a body for the report (no cookies, emails masked). */
export function ex(r, n = 160) {
    return String(r?.text ?? '').replace(/[\w.+-]+@[\w.-]+/g, '<email>').slice(0, n);
}

/* ------------------------------------------------------------ recorder */
const results = [];
export function rec(id, what, r, pass, note = '') {
    const status = typeof r === 'object' && r ? r.status : r;
    const code = typeof r === 'object' && r ? errCode(r) : undefined;
    const row = { id, what, status, code: code ?? null, pass: Boolean(pass), note: String(note).slice(0, 600) };
    results.push(row);
    console.log(`${row.pass ? 'PASS' : 'FAIL'} ${id} :: ${what} -> ${status}${code ? ` ${code}` : ''}${note ? ` | ${row.note}` : ''}`);
    return row;
}
export function saveResults(name) {
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(results, null, 1));
    const f = results.filter((x) => !x.pass);
    console.log(`\n== ${name}: ${results.length - f.length} PASS, ${f.length} FAIL`);
    for (const x of f) console.log(`  FAIL ${x.id} ${x.what} -> ${x.status} ${x.code || ''} ${x.note}`);
}
/** No stack traces, SQL, paths or Prisma internals in an error body. */
export function leaks(r) {
    return /(at \w+ \(|\.js:\d+|prisma|SELECT |INSERT |UPDATE |stack|node_modules|[A-Z]:\\|\/home\/|ER_|P20\d\d)/i.test(String(r?.text || ''));
}

/* ------------------------------------------------------------ fixtures */
const hash = (pw) => bcrypt.hash(pw, 10);
export async function mkUser(tag = 'u', { roles = ['LEARNER'], status = 'active', password = PW, verified = 1 } = {}) {
    const n = next();
    const username = `qa-r11-${RUN}-${tag}${n}`;
    const email = `${username}@example.test`;
    const r = await sql('INSERT INTO users (username, email, password_hash, status, email_verified) VALUES (?, ?, ?, ?, ?)', [username, email, await hash(password), status, verified]);
    const id = Number(r.insertId);
    state.users.push(id); saveState();
    await sql('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?, ?, ?)', [id, 'คิวเอ', `อาร์แปด ${tag}${n}`]);
    await sql("INSERT INTO organization_users (organization_id, user_id, status) VALUES (?, ?, 'active')", [ORG, id]);
    for (const role of roles) await sql('INSERT INTO user_roles (user_id, role_id, organization_id) VALUES (?, ?, ?)', [id, ROLE_IDS[role], ORG]);
    return { id, username, email, roles };
}
export async function mkUserLoggedIn(tag, opts) {
    const u = await mkUser(tag, opts);
    const l = await login(u.username, opts?.password || PW);
    if (!l.cookie) throw new Error(`login ${u.username} failed ${l.status} ${errCode(l)}`);
    u.cookie = l.cookie;
    return u;
}
export const day = (d) => new Date(Date.now() + d * 864e5);
export async function mkCourse({ createdBy = null, instructors = [], mediaCourseId = null, extra = {} } = {}) {
    const n = next();
    const cols = { organization_id: ORG, course_code: `${TAG}-C${n}`, title: `${TAG} หลักสูตร ${n}`, publish_status: 'published', visibility: 'public', created_by: createdBy, media_course_id: mediaCourseId, ...extra };
    const keys = Object.keys(cols);
    const r = await sql(`INSERT INTO courses (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => cols[k]));
    const id = Number(r.insertId);
    state.courses.push(id); saveState();
    for (const uid of instructors) await sql('INSERT INTO course_instructors (course_id, user_id, organization_id) VALUES (?, ?, ?)', [id, uid, ORG]);
    return id;
}
export async function mkMediaCourse({ createdBy, learningStart = null, learningEnd = null, items = 1, mp4File = null }) {
    const n = next();
    const r = await sql('INSERT INTO media_courses (title, created_by, learning_start, learning_end, updated_at) VALUES (?, ?, ?, ?, NOW())', [`${TAG} สื่อ ${n}`, createdBy, learningStart, learningEnd]);
    const id = Number(r.insertId);
    state.mediaCourses.push(id); saveState();
    const itemIds = [];
    for (let i = 0; i < items; i += 1) {
        const it = mp4File
            ? await sql("INSERT INTO media_items (title, type, file_path, mime_type, size_bytes, duration_sec, created_by, updated_at) VALUES (?, 'MP4', ?, 'video/mp4', 64, 120, ?, NOW())", [`${TAG} คลิป ${n}.${i}`, mp4File, createdBy])
            : await sql("INSERT INTO media_items (title, type, youtube_id, duration_sec, created_by, updated_at) VALUES (?, 'YOUTUBE', 'dQw4w9WgXcQ', 120, ?, NOW())", [`${TAG} คลิป ${n}.${i}`, createdBy]);
        const itemId = Number(it.insertId);
        state.mediaItems.push(itemId); saveState();
        await sql('INSERT INTO media_course_items (media_course_id, media_item_id, sort_order) VALUES (?, ?, ?)', [id, itemId, i]);
        itemIds.push(itemId);
    }
    return { id, itemIds };
}
export async function enrol(userId, courseId, { status = 'in_progress', start = null, end = null } = {}) {
    const r = await sql('INSERT INTO enrollments (user_id, course_id, organization_id, status, learning_start_at, learning_end_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, courseId, ORG, status, start, end]);
    return Number(r.insertId);
}
/** A tiny MP4-looking file in MEDIA_STORAGE_DIR (removed by cleanup). */
export function mkMp4File() {
    const dir = path.resolve(process.cwd(), String(envValue('MEDIA_STORAGE_DIR') || 'storage/media'));
    fs.mkdirSync(dir, { recursive: true });
    const name = `qa-r11-${RUN}-${next()}.mp4`;
    const buf = Buffer.alloc(64); buf.write('ftypisom', 4, 'latin1'); buf.writeUInt32BE(24, 0);
    fs.writeFileSync(path.join(dir, name), buf);
    state.files.push(path.join(dir, name)); saveState();
    return name;
}
export function trackAssessment(id) { state.assessments.push(Number(id)); saveState(); }
export const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

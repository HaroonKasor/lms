/*
 * Phase 7 API suite: HTTP, session cache, DB and Mailpit helpers.
 * Live HTTP against the local dev server only (QA_BASE, default http://localhost:3000).
 * DEMO_PASSWORD is required for demo-account login; QA_PASSWORD for throwaway accounts.
 * Never prints cookies, tokens, passwords or .env.local values.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import mariadb from 'mariadb';

export const BASE = process.env.QA_BASE || 'http://localhost:3000';
export const MAILPIT = process.env.QA_MAILPIT || 'http://localhost:8025';
export const RUN = process.env.QA_P7_RUN || `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

const env = {};
dotenv.config({ path: path.resolve('.env.local'), quiet: true, processEnv: env });
/** Read one .env.local value into a variable (never printed). */
export const envValue = (name) => env[name] ?? process.env[name] ?? '';
export const DEMO_PW = process.env.DEMO_PASSWORD || envValue('DEMO_PASSWORD');
export const QA_PW = process.env.QA_PASSWORD || envValue('QA_PASSWORD');

export const randIp = () => `10.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}`;
export const uniq = () => `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

export async function req(p, { method = 'GET', cookie, body, headers = {}, raw, ip, redirect = 'manual', form } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (ip) h['x-forwarded-for'] = ip;
    let payload;
    if (form) payload = form;
    else if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); if (!h['content-type']) h['content-type'] = 'application/json'; }
    const url = p.startsWith('http') ? p : BASE + p;
    const t0 = Date.now();
    const res = await fetch(url, { method, headers: h, body: payload, redirect });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let data = null;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, text, buf, headers: res.headers, ms: Date.now() - t0, setCookie: res.headers.getSetCookie?.() || [], method, path: p };
}

export function cookieFrom(setCookie) {
    const m = setCookie.join(',').match(/lms_session=([^;\s,]+)/);
    return m && m[1] ? `lms_session=${m[1]}` : null;
}

export async function login(username, password = DEMO_PW, { ip = randIp(), rememberMe } = {}) {
    if (!password) throw new Error('DEMO_PASSWORD or QA_PASSWORD is required for login.');
    const r = await req('/api/auth/login', { method: 'POST', ip, body: { username, password, ...(rememberMe ? { rememberMe: true } : {}) } });
    return { ...r, cookie: cookieFrom(r.setCookie) };
}

/* Session cache: one login per account per day, kept outside the repo. */
const CACHE_FILE = path.join(os.tmpdir(), 'gsu-phase7-sessions.json');
let cache = null;
function loadCache() {
    if (cache) return cache;
    try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { cache = {}; }
    return cache;
}
function saveCache() { try { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), { mode: 0o600 }); } catch { /* best effort */ } }
export function forgetSession(username) { loadCache(); delete cache[`${BASE}|${username}`]; saveCache(); }

export async function session(username, password = DEMO_PW) {
    loadCache();
    const key = `${BASE}|${username}`;
    const hit = cache[key];
    if (hit) {
        const me = await req('/api/auth/me', { cookie: hit });
        if (me.status === 200 && (me.data?.user?.username === username || me.data?.username === username)) return hit;
    }
    const r = await login(username, password);
    if (!r.cookie) throw new Error(`login failed for ${username}: ${r.status} ${errCode(r)}`);
    cache[key] = r.cookie;
    saveCache();
    return r.cookie;
}

export function errCode(r) {
    const e = r?.data?.error;
    if (typeof e === 'string') return `legacy:${e.slice(0, 60)}`;
    return e?.code ?? r?.data?.code;
}

/* Local DB (refuses non-local hosts). */
const dbUrl = new URL(String(envValue('DATABASE_URL') || 'mysql://invalid'));
export async function withDb(fn) {
    if (!['127.0.0.1', 'localhost'].includes(dbUrl.hostname)) throw new Error('refusing non-local DB');
    const conn = await mariadb.createConnection({
        host: dbUrl.hostname, port: Number(dbUrl.port || 3306),
        user: decodeURIComponent(dbUrl.username), password: decodeURIComponent(dbUrl.password),
        database: decodeURIComponent(dbUrl.pathname.slice(1)), bigIntAsNumber: true, dateStrings: true,
    });
    try { return await fn(conn); } finally { await conn.end(); }
}
export const sql = (q, params = []) => withDb((c) => c.query(q, params));
export const one = async (q, params = []) => (await sql(q, params))[0];

/* Mailpit (local only). */
export async function mailFor(address, { waitMs = 10000, since = 0, subject } = {}) {
    const end = Date.now() + waitMs;
    while (Date.now() < end) {
        const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`).then((x) => x.json()).catch(() => null);
        const msgs = (r?.messages || []).filter((m) => new Date(m.Created).getTime() >= since - 2000).filter((m) => !subject || subject.test(m.Subject || ''));
        if (msgs.length) return Promise.all(msgs.map((m) => fetch(`${MAILPIT}/api/v1/message/${m.ID}`).then((x) => x.json())));
        await new Promise((ok) => setTimeout(ok, 300));
    }
    return [];
}
export function linksIn(message) {
    const text = `${message?.Text || ''}\n${message?.HTML || ''}`;
    return [...new Set(text.match(/https?:\/\/[^\s"'<>)]+/g) || [])].map((u) => u.replace(/&amp;/g, '&'));
}

/** Poll until fn() returns a truthy value (no fixed sleeps). */
export async function poll(fn, { timeoutMs = 8000, everyMs = 200 } = {}) {
    const end = Date.now() + timeoutMs;
    let last;
    while (Date.now() < end) {
        last = await fn();
        if (last) return last;
        await new Promise((ok) => setTimeout(ok, everyMs));
    }
    return last;
}

/** Keys that must never appear in a response sent to a non-owner. */
export const SECRET_KEYS = /^(password|passwordHash|password_hash|token|tokenHash|secret|sessionSecret|resetToken|verificationToken|filePath|file_path|storagePath|storage_path)$/i;
export function secretKeys(obj, p = '', out = new Set()) {
    if (Array.isArray(obj)) obj.forEach((v) => secretKeys(v, `${p}[]`, out));
    else if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
            if (SECRET_KEYS.test(k) && typeof v !== 'boolean' && v !== null) out.add(`${p}.${k}`); // a boolean flag (e.g. authMethods.password) is not a secret
            secretKeys(v, `${p}.${k}`, out);
        }
    }
    return [...out];
}

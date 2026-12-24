// Required environment variables: DEMO_PASSWORD.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD is required.');
/*
 * QA round 2 shared helpers (live HTTP against the dev server, no mocks).
 * Not a test on its own; imported by the *.qa.mjs scripts in this folder.
 *
 * NOTE on rate limits: on a dev server with no reverse proxy, the right-most
 * X-Forwarded-For entry is client-controlled (TRUSTED_PROXY_HOPS=1 assumes Caddy
 * appends it in production). These scripts send a random XFF on logins only so
 * repeated runs do not lock out 127.0.0.1. Rate-limit probes send no XFF.
 */
import crypto from 'node:crypto';

export const BASE = process.env.QA_BASE || 'http://localhost:3000';
export const PW = DEMO_PASSWORD;
export const SENSITIVE = /password|hash|token|secret|email|phone|username|filePath/i;
export const results = [];

export function check(name, ok, detail = '') {
    results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${String(detail).slice(0, 300)}`);
    return !!ok;
}
export function note(name, detail = '') {
    results.push({ name, ok: null, detail: String(detail).slice(0, 400) });
    console.log(`INFO ${name} :: ${String(detail).slice(0, 300)}`);
}
export function summary() {
    const fail = results.filter((r) => r.ok === false);
    console.log(`\n== ${results.filter((r) => r.ok === true).length} PASS, ${fail.length} FAIL, ${results.filter((r) => r.ok === null).length} INFO`);
    for (const f of fail) console.log(`  FAIL ${f.name} :: ${f.detail}`);
    return fail.length;
}

export const randIp = () => `10.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}`;

export async function req(path, { method = 'GET', cookie, body, headers = {}, raw, json = true, redirect = 'manual' } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); if (!h['content-type']) h['content-type'] = 'application/json'; }
    const t0 = Date.now();
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect });
    const ms = Date.now() - t0;
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let data = null;
    if (json) { try { data = JSON.parse(text); } catch { /* not json */ } }
    return { status: res.status, data, text, buf, headers: res.headers, ms, setCookie: res.headers.getSetCookie?.() || [] };
}

export function cookieFrom(setCookie) {
    const m = setCookie.join(',').match(/lms_session=([^;\s,]+)/);
    return m ? `lms_session=${m[1]}` : null;
}

export async function login(username, password = PW, { xff = randIp() } = {}) {
    const r = await req('/api/auth/login', { method: 'POST', body: { username, password }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    return { ...r, cookie: cookieFrom(r.setCookie) };
}

const cache = new Map();
export async function session(username) {
    if (cache.has(username)) return cache.get(username);
    const r = await login(username);
    if (!r.cookie) throw new Error(`login failed for ${username}: ${r.status} ${r.text.slice(0, 200)}`);
    cache.set(username, r.cookie);
    return r.cookie;
}

export function sensitiveKeys(obj, path = '', out = new Set()) {
    if (Array.isArray(obj)) obj.forEach((v) => sensitiveKeys(v, `${path}[]`, out));
    else if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
            if (SENSITIVE.test(k)) out.add(`${path}.${k}`);
            sensitiveKeys(v, `${path}.${k}`, out);
        }
    }
    return out;
}

export function errCode(r) {
    const e = r?.data?.error;
    return typeof e === 'string' ? `legacy:${e.slice(0, 60)}` : e?.code;
}

// Mailpit helpers (local only).
export const MAILPIT = process.env.QA_MAILPIT || 'http://localhost:8025';
export async function mailFor(address, { waitMs = 8000, since = 0 } = {}) {
    const end = Date.now() + waitMs;
    while (Date.now() < end) {
        const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`).then((x) => x.json()).catch(() => null);
        const msgs = (r?.messages || []).filter((m) => new Date(m.Created).getTime() >= since);
        if (msgs.length) return Promise.all(msgs.map((m) => fetch(`${MAILPIT}/api/v1/message/${m.ID}`).then((x) => x.json())));
        await new Promise((ok) => setTimeout(ok, 500));
    }
    return [];
}
export function linksIn(message) {
    const text = `${message?.Text || ''}\n${message?.HTML || ''}`;
    return [...new Set(text.match(/https?:\/\/[^\s"'<>)]+/g) || [])].map((u) => u.replace(/&amp;/g, '&'));
}

export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const uniq = () => `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

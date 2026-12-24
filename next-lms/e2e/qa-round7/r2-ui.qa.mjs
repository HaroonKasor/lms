#!/usr/bin/env node
/*
 * QA round 7 re-check, browser part (Chromium via playwright-core, QA_BASE :3005):
 * every real UI logout path (shell user menu, admin shell, legacy Navbar, idle
 * guard, session-expired dialog, forced password change), cross-site logout from
 * another origin, legacy media-course covers vs the client allowlist, and CSP
 * violations / page errors on the main pages, the course player and the book reader.
 * Run from next-lms/:  node e2e/qa-round7/r2-ui.qa.mjs
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { login, BASE, envValue, DEMO_PW } from '../phase7/lib/core.mjs';
import { req, one, sql, rec, saveResults, mkUser, mkBook, admin, cleanup, errCode, QA_PW, TAG7, OUT } from './lib.mjs';

const SHOTS = path.join(OUT, 'shots-r2');
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });
const host = new URL(BASE).hostname;
const G = (g) => (id, what, status, pass, note = '') => rec(g, id, what, { status }, pass, note);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cookieVal = (c) => c?.split(';')[0].split('=').slice(1).join('=');
const ONLY = (process.argv.find((x) => x.startsWith('--only=')) || '').slice(7);
const on = (k) => !ONLY || ONLY.split(',').includes(k);
const INIT = `document.addEventListener('securitypolicyviolation', (e) => { (window.__csp ||= []).push(e.violatedDirective + ' ' + e.blockedURI); });`;

async function open(cookie, { width = 1440, height = 900 } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    if (cookie) await ctx.addCookies([{ name: 'lms_session', value: cookieVal(cookie), domain: host, path: '/', httpOnly: true }]);
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    const log = { logout: [], errors: [], console: [] };
    page.on('response', (r) => { if (r.url().includes('/api/auth/logout')) log.logout.push(`${r.request().method()} ${r.status()}`); });
    page.on('pageerror', (e) => log.errors.push(String(e.message).slice(0, 160)));
    page.on('console', (m) => { if (m.type() === 'error') log.console.push(m.text().slice(0, 160)); });
    return { ctx, page, log };
}
const meStatus = async (ctx) => (await ctx.request.get(`${BASE}/api/auth/me`)).status();
const serverMe = async (cookie) => (await req('/api/auth/me', { cookie })).status;

async function flow(name, what, user, run) {
    const t = G('logout-ui');
    const { ctx, page, log } = await open(user.cookie);
    let note = '';
    try { note = (await run(page, ctx, log)) || ''; } catch (e) { note = `ERROR ${e.message.split('\n')[0]}`; }
    await page.screenshot({ path: path.join(SHOTS, `logout-${name}.png`) }).catch(() => {});
    const url = page.url();
    const me = await meStatus(ctx).catch(() => 'n/a');
    let old = await serverMe(user.cookie);
    if (old === 403) old = (await req('/api/auth/touch', { method: 'POST', cookie: user.cookie, headers: { origin: BASE }, body: {} })).status === 401 ? 401 : `403(touch ${(await req('/api/auth/touch', { method: 'POST', cookie: user.cookie, headers: { origin: BASE }, body: {} })).status})`;
    const posts = log.logout.filter((x) => x.startsWith('POST'));
    const pass = posts.length > 0 && posts.every((x) => /POST (200|401)/.test(x)) && /\/login/.test(url) && me === 401 && old === 401;
    t(name, what, posts.join(',') || 'no POST', pass, `${note} | logout calls ${log.logout.join(',') || 'none'} | url ${url.replace(BASE, '')} | me(browser)=${me} old cookie=${old} | pageerrors ${log.errors.length}${log.console.length ? ` | console: ${log.console.slice(0, 3).join(' / ')}` : ''}`);
    await ctx.close();
}

async function main() {
    const a = await admin();

    /* -------------------------------------------------------- logout paths */
    if (on('logout')) {
    await flow('shell-learner', 'learner shell (/dashboard): user menu -> ออกจากระบบ', await mkUser('LEARNER', 'ui'), async (page) => {
        await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
        await page.getByRole('button', { name: /เมนูบัญชีของ/ }).first().click();
        await page.getByRole('menuitem', { name: 'ออกจากระบบ' }).click();
        await page.waitForURL(/\/login/, { timeout: 15000 });
        await page.waitForLoadState('networkidle');
    });
    await flow('shell-admin', 'admin shell (/admin-dashboard): user menu -> ออกจากระบบ', await mkUser('ADMIN', 'uiadm'), async (page) => {
        await page.goto(`${BASE}/admin-dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.getByRole('button', { name: /เมนูบัญชีของ/ }).first().click({ timeout: 30000 });
        await page.getByRole('menuitem', { name: 'ออกจากระบบ' }).click();
        await page.waitForURL(/\/login/, { timeout: 15000 });
        await page.waitForLoadState('networkidle');
    });
    await flow('legacy-navbar', 'legacy Navbar (/my-learning): avatar -> Logout', await mkUser('LEARNER', 'uinav'), async (page) => {
        await page.goto(`${BASE}/my-learning`, { waitUntil: 'networkidle' });
        const where = page.url().replace(BASE, '');
        await page.locator('div.cursor-pointer.group:has(img.rounded-full)').first().click();
        await page.getByRole('button', { name: 'Logout' }).first().click();
        await page.waitForURL(/\/login/, { timeout: 15000 });
        await page.waitForLoadState('networkidle');
        return `page ${where}`;
    });
    await flow('idle-guard', 'idle guard: 91 minutes without activity (page.clock)', await mkUser('LEARNER', 'uiidle'), async (page) => {
        await page.clock.install({ time: new Date() });
        await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
        await page.clock.fastForward('01:31:00');
        await page.clock.runFor(20_000);
        await page.waitForURL(/\/login/, { timeout: 15000 });
        await page.waitForLoadState('networkidle').catch(() => {});
        return `url has timeout=${/timeout=1/.test(page.url())}`;
    });
    {
        const u = await mkUser('LEARNER', 'uiexp');
        await flow('session-expired', 'session expired dialog: server revokes, next API call -> dialog -> ใช้บัญชีอื่น', u, async (page) => {
            await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });
            const rv = await req('/api/auth/logout', { method: 'POST', cookie: u.cookie, headers: { origin: BASE }, body: {} });
            const field = page.getByLabel('เบอร์โทรศัพท์').first();
            await field.fill('0812345678');
            await page.getByRole('button', { name: 'บันทึก' }).first().click();
            const dlg = page.getByRole('dialog', { name: 'เข้าสู่ระบบอีกครั้ง' });
            await dlg.waitFor({ timeout: 15000 });
            await page.screenshot({ path: path.join(SHOTS, 'logout-session-expired-dialog.png') });
            await dlg.getByRole('button', { name: 'ใช้บัญชีอื่น' }).click();
            await page.waitForURL(/\/login/, { timeout: 15000 });
            return `server revoke ${rv.status}`;
        });
    }
    {
        const ad = await admin();
        const username = `qa-r7-${TAG7.slice(6).toLowerCase()}-mcp`;
        const email = `${username}@example.test`;
        const cr = await req('/api/users', { method: 'POST', cookie: ad, body: { username, email, password: QA_PW, fullName: 'คิวเอ เปลี่ยนรหัส', role: 'LEARNER', mustChangePassword: true } });
        const id = cr.data?.user?.id;
        if (id) (await import('./lib.mjs')).trackUser({ id, username, email });
        const l = await login(username, QA_PW);
        await flow('forced-change', 'forced password change page: ออกจากระบบ', { cookie: l.cookie }, async (page) => {
            await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
            const at = page.url().replace(BASE, '');
            await page.getByRole('button', { name: 'ออกจากระบบ' }).first().click();
            await page.waitForURL(/\/login/, { timeout: 15000 });
            return `create ${cr.status} mcp=${cr.data?.user?.mustChangePassword}; landed on ${at}`;
        });
    }

    }
    /* -------------------------------------------------------- cross-site logout from another origin */
    if (on('xsite')) {
        const t = G('logout-xsite');
        for (const sameSite of ['None', 'Lax']) {
            const u = await mkUser('LEARNER', 'uixs');
            const ctx = await browser.newContext();
            // SameSite=None + Secure is accepted on http://localhost by Chromium, so the cookie IS sent cross-site:
            // the server-side Origin / Sec-Fetch-Site check is then the only defence.
            await ctx.addCookies([{ name: 'lms_session', value: cookieVal(u.cookie), domain: host, path: '/', httpOnly: true, secure: sameSite === 'None', sameSite }]);
            const page = await ctx.newPage();
            const seen = [];
            page.on('response', (r) => { if (r.url().includes('/api/auth/logout')) seen.push(`${r.request().method()} ${r.status()} origin=${r.request().headers().origin || '-'}`); });
            await ctx.route('http://attacker.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html',
                body: `<form id=f method=POST action="${BASE}/api/auth/logout" enctype="text/plain"><input name=a value=b></form><img src="${BASE}/api/auth/logout">` }));
            await page.goto('http://attacker.test/', { waitUntil: 'load' });
            const fetchRes = await page.evaluate(async (target) => {
                try { const r = await fetch(`${target}/api/auth/logout`, { method: 'POST', credentials: 'include', mode: 'no-cors' }); return r.type; } catch (e) { return `err ${e.message}`; }
            }, BASE);
            await sleep(500);
            const [nav] = await Promise.all([page.waitForNavigation({ timeout: 10000 }).catch(() => null), page.evaluate(() => document.getElementById('f').submit())]);
            const body = (await page.content()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160);
            const server = await serverMe(u.cookie);
            t(`attacker-${sameSite}`, `attacker origin page: <img> GET, no-cors fetch POST, top-level form POST (cookie SameSite=${sameSite})`, `${nav?.status() ?? 'no nav'}`, server === 200,
                `fetch=${fetchRes}; form -> ${nav?.status()} "${body}"; logout requests: ${seen.join(' ; ') || 'none'}; session afterwards: ${server}`);
            await ctx.close();
        }
    }

    /* -------------------------------------------------------- legacy media-course covers vs client allowlist */
    if (on('f2')) {
        const t = G('F2-ui');
        const avatar = fs.readdirSync(path.join('public', 'uploads', 'courses')).find((f) => /^avatar-[\w-]+\.png$/.test(f));
        const good = `/api/uploads/image?file=${avatar}`;
        const ids = [];
        for (const [title, cover] of [[`${TAG7} legacy-logout`, '/api/auth/logout'], [`${TAG7} legacy-ext`, 'https://evil.example/p.gif'], [`${TAG7} legacy-rel`, '/images/course.png'], [`${TAG7} ok-cover`, good]]) {
            const r = await sql('INSERT INTO media_courses (title, cover_path, created_by, updated_at) VALUES (?, ?, 36, NOW())', [title, cover]);
            ids.push(Number(r.insertId));
        }
        const { ctx, page, log } = await open(a);
        const reqs = [];
        page.on('request', (r) => { if (/auth\/logout|evil\.example|uploads\/image|images\/course\.png/.test(r.url())) reqs.push(`${r.method()} ${r.url().replace(BASE, '')}`); });
        await page.goto(`${BASE}/admin-dashboard/media/courses`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(SHOTS, 'media-courses-legacy-covers.png'), fullPage: true });
        const me = await meStatus(ctx);
        t('legacy-rows', 'admin opens media courses with legacy cover rows (/api/auth/logout, external, /images/course.png) + one allowlisted cover',
            reqs.join(',') || 'none', me === 200 && !reqs.some((x) => /logout|evil/.test(x)) && reqs.some((x) => x.includes(avatar)),
            `requests: ${reqs.join(' ; ') || 'none'} | me=${me} | csp=${JSON.stringify(await page.evaluate(() => window.__csp || []))}`);
        await ctx.close();
        await sql(`DELETE FROM media_courses WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    }

    /* -------------------------------------------------------- CSP + page errors */
    if (on('pages')) {
        const t = G('pages');
        const learner = await mkUser('LEARNER', 'uicsp');
        const demoL = (await login('demo-learner', DEMO_PW)).cookie;
        const book = await mkBook({ cookie: a });
        const pages = [
            ['/', null], ['/courses', null], ['/login', null], ['/about', null], ['/dashboard', learner.cookie], ['/books', learner.cookie],
            ['/admin-dashboard/media', a], ['/admin-dashboard/media/courses', a], ['/courses/46', null],
            ['/courses/52/play', demoL], ['/courses/46/learn', demoL], [`/books/${book.id}`, a],
        ];
        for (const [p, cookie] of pages) {
            for (const width of [1440, 390]) {
                const { ctx, page, log } = await open(cookie, { width, height: width === 390 ? 844 : 900 });
                const r = await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle' }).catch((e) => ({ status: () => `ERR ${e.message.slice(0, 60)}` }));
                await page.waitForTimeout(p.startsWith('/books/') ? 3000 : 800);
                await page.waitForLoadState('networkidle').catch(() => {});
                let csp = [];
                for (let i = 0; i < 3; i += 1) { try { csp = await page.evaluate(() => window.__csp || []); break; } catch { await page.waitForTimeout(1000); } }
                const extra = p.startsWith('/books/') ? ` canvas=${await page.locator('canvas').count()}` : '';
                if (width === 1440) await page.screenshot({ path: path.join(SHOTS, `page${p.replace(/\W+/g, '_') || '_root'}.png`) });
                t(`${p}@${width}`, `CSP violations / page errors on ${p} at ${width}px`, `${r?.status?.()}`, csp.length === 0 && log.errors.length === 0,
                    `final ${page.url().replace(BASE, '')} csp=${JSON.stringify(csp).slice(0, 200)} errors=${JSON.stringify(log.errors).slice(0, 200)}${extra}`);
                await ctx.close();
            }
        }
        // top-level navigation to a sandboxed media file
        const { ctx, page } = await open(a);
        const r = await page.goto(`${BASE}/api/media/stream/41`, { waitUntil: 'domcontentloaded' }).catch(() => null);
        await page.waitForTimeout(2500);
        const v = await page.evaluate(() => { const el = document.querySelector('video'); return el ? { rs: el.readyState, err: el.error?.code ?? null, dur: el.duration } : null; }).catch((e) => `eval blocked: ${e.message.slice(0, 80)}`);
        await page.screenshot({ path: path.join(SHOTS, 'media-stream-toplevel.png') });
        t('media-toplevel', 'open /api/media/stream/41 directly in a tab (sandbox CSP)', `${r?.status()}`, true, `video=${JSON.stringify(v)} (info)`);
        await ctx.close();
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
await browser.close();
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r2-ui');
if (failed) process.exitCode = 1;

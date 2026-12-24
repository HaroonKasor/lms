#!/usr/bin/env node
/*
 * QA round 7 re-check, browser part B: logout paths that need a real UI sign-in
 * (session-expired dialog -> "ใช้บัญชีอื่น") and the legacy Navbar on the pages
 * that still render it. Run from next-lms/ with DEMO_PASSWORD / QA_PASSWORD set:
 *   node e2e/qa-round7/r2-ui-b.qa.mjs
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { BASE, envValue } from '../phase7/lib/core.mjs';
import { req, rec, saveResults, mkUser, cleanup, admin, QA_PW, OUT } from './lib.mjs';

const SHOTS = path.join(OUT, 'shots-r2');
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });

async function uiLogin(page, u) {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type=email], input[autocomplete=username], input[name=email], input[name=username]').first().fill(u.username);
    await page.locator('input[type=password]').first().fill(QA_PW);
    await page.locator('button[type=submit]').first().click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 });
    await page.waitForLoadState('networkidle').catch(() => {});
}

async function flow(name, what, run) {
    const u = await mkUser('LEARNER', 'uib');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const calls = [];
    page.on('response', (r) => { if (r.url().includes('/api/auth/logout')) calls.push(`${r.request().method()} ${r.status()}`); });
    let note = '';
    try {
        await uiLogin(page, u);
        const cookie = (await ctx.cookies()).filter((c) => c.name === 'lms_session').map((c) => `lms_session=${c.value}`)[0];
        note = (await run(page, cookie)) || '';
        u.browserCookie = cookie;
    } catch (e) { note = `ERROR ${e.message.split('\n')[0]}`; }
    await page.screenshot({ path: path.join(SHOTS, `logout-${name}.png`) }).catch(() => {});
    const me = (await ctx.request.get(`${BASE}/api/auth/me`)).status();
    const old = u.browserCookie ? (await req('/api/auth/me', { cookie: u.browserCookie })).status : 'n/a';
    const posts = calls.filter((c) => c.startsWith('POST'));
    rec('logout-ui-b', name, what, { status: calls.join(',') || 'no call' }, posts.length > 0 && posts.every((c) => /POST (200|401)/.test(c)) && /\/login/.test(page.url()) && me === 401 && old === 401,
        `${note} | calls ${calls.join(',') || 'none'} | url ${page.url().replace(BASE, '')} | me=${me} old=${old}`);
    await ctx.close();
}

async function main() {
    // book reader with a real seeded PDF, file served with the sandbox CSP
    {
        const a = await admin();
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        await ctx.addCookies([{ name: 'lms_session', value: a.split(';')[0].split('=').slice(1).join('='), domain: new URL(BASE).hostname, path: '/', httpOnly: true }]);
        await ctx.addInitScript("document.addEventListener('securitypolicyviolation', (e) => { (window.__csp ||= []).push(e.violatedDirective + ' ' + e.blockedURI); });");
        const page = await ctx.newPage();
        const files = [];
        page.on('response', (r) => { if (/\/api\/books\/\d+\/file/.test(r.url())) files.push(`${r.status()} csp=${r.headers()['content-security-policy'] || '-'}`); });
        await page.goto(`${BASE}/books/1`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(3000);
        const canvas = await page.locator('canvas').count();
        const csp = await page.evaluate(() => window.__csp || []);
        await page.screenshot({ path: path.join(SHOTS, 'book-reader-1.png') });
        rec('reader', 'book-1', 'book reader renders a seeded PDF while /api/books/:id/file carries the sandbox CSP', { status: `canvas ${canvas}` }, canvas > 0 && csp.length === 0, `file responses ${files.join(' ; ')} csp=${JSON.stringify(csp)}`);
        await ctx.close();
    }
    await flow('session-expired', 'UI sign-in, server revokes the session, save on /profile -> dialog -> ใช้บัญชีอื่น', async (page, cookie) => {
        await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });
        const rv = await req('/api/auth/logout', { method: 'POST', cookie, headers: { origin: BASE }, body: {} });
        await page.getByLabel('เบอร์โทรศัพท์').first().fill('0812345678');
        await page.getByRole('button', { name: 'บันทึก' }).first().click();
        const dlg = page.getByRole('dialog', { name: 'เข้าสู่ระบบอีกครั้ง' });
        await dlg.waitFor({ timeout: 15000 });
        await page.screenshot({ path: path.join(SHOTS, 'logout-session-expired-dialog.png') });
        await dlg.getByRole('button', { name: 'ใช้บัญชีอื่น' }).click();
        await page.waitForURL(/\/login/, { timeout: 15000 });
        return `server revoke ${rv.status}`;
    });
    for (const p of ['/learner-dashboard', '/my-learning']) {
        await flow(`navbar${p.replace(/\W+/g, '-')}`, `legacy Navbar on ${p}: avatar -> Logout`, async (page) => {
            await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle' });
            const at = page.url().replace(BASE, '');
            const trigger = page.locator('div.cursor-pointer.group:has(img.rounded-full)').first();
            if (!(await trigger.count())) return `no legacy Navbar on ${at}`;
            await trigger.click();
            await page.getByRole('button', { name: 'Logout' }).first().click();
            await page.waitForURL(/\/login/, { timeout: 15000 });
            return `page ${at}`;
        });
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
await browser.close();
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r2-ui-b');
if (failed) process.exitCode = 1;

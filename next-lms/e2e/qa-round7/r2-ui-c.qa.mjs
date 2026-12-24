#!/usr/bin/env node
/* QA round 7 re-check: legacy Navbar logout on the course player (/courses/52/learn), demo-learner session
 * (a fresh session of its own; only that session is ended). Run from next-lms/ with DEMO_PASSWORD set. */
import './env.mjs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { login, BASE, envValue, DEMO_PW, req } from '../phase7/lib/core.mjs';
import { rec, saveResults, OUT } from './lib.mjs';

const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });
const l = await login('demo-learner', DEMO_PW);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([{ name: 'lms_session', value: l.cookie.split(';')[0].split('=').slice(1).join('='), domain: new URL(BASE).hostname, path: '/', httpOnly: true }]);
const page = await ctx.newPage();
const calls = [];
page.on('response', (r) => { if (r.url().includes('/api/auth/logout')) calls.push(`${r.request().method()} ${r.status()}`); });
let note = '';
try {
    await page.goto(`${BASE}/courses/52/learn`, { waitUntil: 'networkidle' });
    note = `page ${page.url().replace(BASE, '')}`;
    await page.locator('div.cursor-pointer.group:has(img.rounded-full)').first().click({ timeout: 15000 });
    await page.getByRole('button', { name: 'Logout' }).first().click();
    await page.waitForURL(/\/login/, { timeout: 15000 });
} catch (e) { note += ` ERROR ${e.message.split('\n')[0]}`; }
await page.screenshot({ path: path.join(OUT, 'shots-r2', 'logout-navbar-player.png') }).catch(() => {});
const me = (await ctx.request.get(`${BASE}/api/auth/me`)).status();
const old = (await req('/api/auth/me', { cookie: l.cookie })).status;
rec('logout-ui-c', 'navbar-player', 'legacy Navbar on the course player: avatar -> Logout', { status: calls.join(',') || 'none' },
    calls.includes('POST 200') && /\/login/.test(page.url()) && me === 401 && old === 401, `${note} | calls ${calls.join(',')} | url ${page.url().replace(BASE, '')} | me=${me} old=${old}`);
await browser.close();
saveResults('r2-ui-c');

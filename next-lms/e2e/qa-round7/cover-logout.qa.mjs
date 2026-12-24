#!/usr/bin/env node
/*
 * QA round 7 — an instructor-controlled media course coverPath ("/api/auth/logout")
 * rendered as <img> in the admin media course list: does it sign the viewing admin out?
 */
import './env.mjs';
import { chromium } from 'playwright-core';
import { login, BASE, envValue, req, DEMO_PW } from '../phase7/lib/core.mjs';
import { rec, saveResults, cleanup, mkUser, admin, OUT } from './lib.mjs';

const a = await admin();
const iA = await mkUser('INSTRUCTOR', 'cv');
const mc = await req('/api/admin/media/courses', { method: 'POST', cookie: iA.cookie, body: { title: `qa-r7 cover ${Date.now()}`, coverPath: '/api/auth/logout' } });
const id = mc.data?.id ?? mc.data?.course?.id;
rec('cover', 'create', 'instructor POST media course coverPath=/api/auth/logout', mc, [200, 201].includes(mc.status), `id ${id}`);

const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const l = await login('demo-admin', DEMO_PW);
const cookieVal = l.cookie.split('=').slice(1).join('=');
await ctx.addCookies([{ name: 'lms_session', value: cookieVal, domain: new URL(BASE).hostname, path: '/', httpOnly: true }]);
const page = await ctx.newPage();
const hits = [];
page.on('request', (r) => { if (/\/api\/auth\/logout/.test(r.url())) hits.push(`${r.method()} ${r.resourceType()}`); });
await page.goto(`${BASE}/admin-dashboard/media/courses`, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}/shots/admin-media-courses-cover-logout.png` });
const me = await req('/api/auth/me', { cookie: l.cookie });
rec('cover', 'admin-logged-out', 'admin opens media course list; is the admin session revoked by the <img src=/api/auth/logout>?', me, me.status === 200, `logout requests from page: ${hits.join(',') || 'none'}; /api/auth/me after = ${me.status}`);
await browser.close();
if (id) await req(`/api/admin/media/courses/${id}`, { method: 'DELETE', cookie: a });
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(';'));
saveResults('cover-logout');

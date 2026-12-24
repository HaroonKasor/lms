// QA r7: re-check page errors at 390 on /courses and /admin-dashboard/media/courses (records message + stack head).
import './env.mjs';
import { chromium } from 'playwright-core';
import { login, BASE, envValue, DEMO_PW } from '../phase7/lib/core.mjs';
const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });
for (const [p, user] of [['/courses', null], ['/admin-dashboard/media/courses', 'demo-admin'], ['/courses', 'demo-learner']]) {
  for (const w of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, reducedMotion: 'reduce' });
    if (user) { const l = await login(user, DEMO_PW); await ctx.addCookies([{ name: 'lms_session', value: l.cookie.split('=').slice(1).join('='), domain: new URL(BASE).hostname, path: '/' }]); }
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push(`${e.message} @ ${(e.stack || '').split('\n').slice(1, 3).join(' | ').slice(0, 200)}`));
    await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 90000 });
    await page.waitForTimeout(1500);
    console.log(`${p} @${w} user=${user || 'anon'}: ${errs.length ? errs.join(' || ') : 'no page errors'}`);
    await ctx.close();
  }
}
await browser.close();

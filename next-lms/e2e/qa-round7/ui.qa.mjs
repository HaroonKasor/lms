#!/usr/bin/env node
/*
 * QA round 7 — UI checks in Chromium against QA_BASE (default :3005):
 * splash trace (opacity per frame, CPU-throttled), skip on click, second visit,
 * reduced motion, overlay never blocks clicks, titles, icons, CSP violations,
 * YouTube embed, screenshots at 1440/390, 390px horizontal overflow, admin media
 * list four states (via request interception). Run from next-lms/.
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { login, BASE, envValue, DEMO_PW } from '../phase7/lib/core.mjs';
import { rec, saveResults, OUT } from './lib.mjs';

const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: envValue('CHROMIUM_PATH') || undefined, headless: true });
const host = new URL(BASE).hostname;
const G = (g) => (id, what, status, pass, note) => rec(g, id, what, { status }, pass, note);

async function ctxFor({ width = 1440, height = 900, reducedMotion = 'no-preference', user } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion });
    if (user) {
        const l = await login(user, DEMO_PW);
        const v = l.cookie?.split('=').slice(1).join('=');
        if (v) await ctx.addCookies([{ name: 'lms_session', value: v, domain: host, path: '/', httpOnly: true }]);
    }
    return ctx;
}

const TRACE = `(() => { window.__trace = []; const t0 = performance.now();
  const tick = () => { const el = document.getElementById('gsu-splash');
    if (el) { const cs = getComputedStyle(el); const lk = el.querySelector('.gsu-splash-lockup');
      window.__trace.push({ t: Math.round(performance.now() - t0), hidden: el.hidden, op: Number(cs.opacity), vis: cs.visibility, cls: el.className, lockOp: lk ? Number(getComputedStyle(lk).opacity) : null }); }
    if (performance.now() - t0 < 6000) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  document.addEventListener('securitypolicyviolation', (e) => { (window.__csp ||= []).push(e.violatedDirective + ' ' + e.blockedURI); });
})();`;

/* ---------------------------------------------------------------- splash */
{
    const t = G('splash');
    for (const [w, h, cpu] of [[1440, 900, 1], [390, 844, 1], [390, 844, 4], [1440, 900, 6]]) {
        const ctx = await ctxFor({ width: w, height: h });
        await ctx.addInitScript(TRACE);
        const page = await ctx.newPage();
        if (cpu > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu }); }
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForTimeout(5000);
        const tr = await page.evaluate(() => window.__trace || []);
        const shown = tr.filter((x) => !x.hidden && x.vis !== 'hidden');
        // a rebound: opacity went below 0.9 and later came back above 0.95 while still visible
        let minSoFar = 1; let rebound = null;
        for (const x of shown) { if (x.op < minSoFar) minSoFar = x.op; if (minSoFar < 0.9 && x.op > 0.95 && !rebound) rebound = x; }
        const firstShown = shown[0]?.t; const lastShown = shown.at(-1)?.t;
        fs.writeFileSync(path.join(OUT, `splash-trace-${w}-cpu${cpu}.json`), JSON.stringify(tr));
        t(`trace-${w}-cpu${cpu}`, `cold visit ${w}px CPU x${cpu}: overlay visible span and opacity rebound`, `${firstShown}→${lastShown}ms`, !rebound && shown.length > 0 && (lastShown - firstShown) < 2200,
            rebound ? `REBOUND at ${rebound.t}ms op=${rebound.op} cls="${rebound.cls}" after min ${minSoFar.toFixed(2)}` : `no rebound; frames=${shown.length}`);
        const end = await page.evaluate(() => { const el = document.getElementById('gsu-splash'); const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return { hidden: el?.hidden, vis: el && getComputedStyle(el).visibility, topIsSplash: !!(top && el && el.contains(top)) }; });
        t(`ended-${w}-cpu${cpu}`, 'after 5 s the overlay is hidden and not hit-testable', JSON.stringify(end), end.hidden === true && !end.topIsSplash);
        await ctx.close();
    }
    // skip on click
    {
        const ctx = await ctxFor();
        await ctx.addInitScript(TRACE);
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForFunction(() => { const el = document.getElementById('gsu-splash'); return el && !el.hidden; }, null, { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(250);
        const before = await page.evaluate(() => location.pathname);
        await page.mouse.click(720, 450);
        await page.waitForTimeout(260);
        const st = await page.evaluate(() => { const el = document.getElementById('gsu-splash'); return { hidden: el?.hidden, op: el && getComputedStyle(el).opacity, path: location.pathname }; });
        t('skip-click', 'click during the splash hides it within ~160 ms and does not navigate', JSON.stringify(st), st.hidden === true && st.path === before);
        // second visit in the same tab/session
        await page.goto(`${BASE}/about`, { waitUntil: 'domcontentloaded' });
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForTimeout(1200);
        const tr2 = await page.evaluate(() => (window.__trace || []).filter((x) => !x.hidden).length);
        t('second-visit', 'second full load in the same session: no splash', `visibleFrames=${tr2}`, tr2 === 0);
        // new tab in the same browser context (sessionStorage is per tab)
        const p2 = await ctx.newPage();
        await p2.goto(`${BASE}/`, { waitUntil: 'commit' });
        await p2.waitForTimeout(1200);
        const tr3 = await p2.evaluate(() => (window.__trace || []).filter((x) => !x.hidden).length);
        t('new-tab', 'new tab in the same browser (info: sessionStorage is per tab)', `visibleFrames=${tr3}`, true, tr3 > 0 ? 'splash shows again in a new tab' : 'no splash in new tab');
        await ctx.close();
    }
    // keyboard skip
    {
        const ctx = await ctxFor();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForFunction(() => { const el = document.getElementById('gsu-splash'); return el && !el.hidden; }, null, { timeout: 15000 }).catch(() => {});
        await page.keyboard.press('Tab');
        await page.waitForTimeout(260);
        const hidden = await page.evaluate(() => document.getElementById('gsu-splash')?.hidden);
        t('skip-key', 'key press skips the splash', String(hidden), hidden === true);
        await ctx.close();
    }
    // reduced motion
    {
        const ctx = await ctxFor({ reducedMotion: 'reduce' });
        await ctx.addInitScript(TRACE);
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForTimeout(2000);
        const tr = await page.evaluate(() => (window.__trace || []).filter((x) => !x.hidden && x.vis !== 'hidden').length);
        t('reduced-motion', 'prefers-reduced-motion: reduce → no splash frame', `visibleFrames=${tr}`, tr === 0);
        await ctx.close();
    }
    // bot UA
    {
        const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
        await ctx.addInitScript(TRACE);
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'commit' });
        await page.waitForTimeout(1500);
        const tr = await page.evaluate(() => (window.__trace || []).filter((x) => !x.hidden).length);
        t('bot', 'Googlebot UA → no splash', `visibleFrames=${tr}`, tr === 0);
        await ctx.close();
    }
    // splash on a deep link and on a learner page (info)
    for (const p of ['/courses', '/login']) {
        const ctx = await ctxFor();
        await ctx.addInitScript(TRACE);
        const page = await ctx.newPage();
        await page.goto(`${BASE}${p}`, { waitUntil: 'commit' });
        await page.waitForTimeout(1500);
        const tr = await page.evaluate(() => (window.__trace || []).filter((x) => !x.hidden).length);
        t(`first-load-${p}`, `first load of ${p} (info)`, `visibleFrames=${tr}`, true, tr ? 'splash shows on any first page' : 'no splash');
        await ctx.close();
    }
}

/* ---------------------------------------------------------------- titles, icons, CSP, screenshots */
{
    const t = G('page');
    const pages = [['/', null], ['/about', null], ['/courses', null], ['/login', null], ['/courses/46', null], ['/dashboard', 'demo-learner'], ['/admin-dashboard/media', 'demo-admin'], ['/admin-dashboard/media/courses', 'demo-admin']];
    for (const [w, h] of [[1440, 900], [390, 844]]) {
        for (const [p, user] of pages) {
            const ctx = await ctxFor({ width: w, height: h, user, reducedMotion: 'reduce' });
            await ctx.addInitScript(TRACE);
            const page = await ctx.newPage();
            const consoleErr = [];
            page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy|Refused to/i.test(m.text())) consoleErr.push(m.text().slice(0, 200)); });
            page.on('pageerror', (e) => consoleErr.push(`pageerror ${e.message.slice(0, 160)}`));
            const resp = await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 90000 }).catch((e) => ({ status: () => `ERR ${e.message.slice(0, 60)}` }));
            await page.waitForTimeout(800);
            const info = await page.evaluate(() => ({
                title: document.title,
                icons: [...document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="shortcut icon"]')].map((l) => `${l.rel}:${l.getAttribute('href')}:${l.getAttribute('type') || ''}:${l.getAttribute('sizes') || ''}`),
                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                csp: window.__csp || [],
                oldLogo: !!document.querySelector('img[src*="skillup_logo"]'),
                iframes: [...document.querySelectorAll('iframe')].map((f) => f.src.slice(0, 80)),
            }));
            const name = `${p === '/' ? 'home' : p.replace(/\//g, '_').replace(/^_/, '')}-${w}.png`;
            await page.screenshot({ path: path.join(SHOTS, name), fullPage: w === 390 && !user ? false : false });
            const status = typeof resp?.status === 'function' ? resp.status() : '?';
            if (w === 1440) {
                const dbl = /GoSkillUp.*GoSkillUp/.test(info.title);
                t(`title-${p}`, `title of ${p}`, status, !dbl && info.title.length > 0, `"${info.title}"`);
                t(`icons-${p}`, `icon links on ${p}`, status, info.icons.some((x) => /icon\.svg/.test(x)) && info.icons.some((x) => /apple-icon/.test(x)) && !info.icons.some((x) => /skillup_logo/.test(x)), info.icons.join(' | '));
            }
            t(`csp-${p}-${w}`, `no CSP violation / console error on ${p} @${w}`, status, info.csp.length === 0 && !consoleErr.some((e) => /Content Security Policy|Refused to/i.test(e)), [...info.csp, ...consoleErr].slice(0, 4).join(' || ') || 'clean');
            t(`console-${p}-${w}`, `console errors on ${p} @${w} (info)`, status, true, consoleErr.slice(0, 3).join(' || ') || 'none');
            if (w === 390) t(`overflow-${p}`, `no horizontal scroll at 390 on ${p}`, status, info.overflow <= 0, `overflow ${info.overflow}px`);
            t(`old-logo-${p}-${w}`, `no legacy skillup_logo image on ${p}`, status, !info.oldLogo);
            await ctx.close();
        }
    }
    // About roadmap copy
    {
        const ctx = await ctxFor({ reducedMotion: 'reduce' });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/about`, { waitUntil: 'networkidle' });
        const txt = await page.evaluate(() => document.body.innerText);
        t('about-copy', 'About roadmap has the new copy and no "แอปมือถือ"', 200, txt.includes('ใช้งานบนมือถือและแท็บเล็ตได้เต็มรูปแบบ') && txt.includes('หน้าเว็บและเนื้อหาภาษาไทย/อังกฤษ') && !txt.includes('แอปมือถือ'), txt.includes('แอปมือถือ') ? 'still mentions แอปมือถือ' : '');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(400);
        await page.locator('text=ใช้งานบนมือถือและแท็บเล็ตได้เต็มรูปแบบ').first().scrollIntoViewIfNeeded().catch(() => {});
        await page.screenshot({ path: path.join(SHOTS, 'about-roadmap-390.png') });
        await ctx.close();
    }
    // YouTube on a learner play page
    for (const cid of [252, 50, 52]) {
        const ctx = await ctxFor({ user: 'demo-learner', reducedMotion: 'reduce' });
        const page = await ctx.newPage();
        const blocked = [];
        page.on('console', (m) => { if (/Content Security Policy|Refused to (frame|load)/i.test(m.text())) blocked.push(m.text().slice(0, 200)); });
        await page.goto(`${BASE}/courses/${cid}/play`, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => {});
        await page.waitForTimeout(2500);
        const frames = await page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.src.slice(0, 90)));
        const yt = page.frames().filter((f) => /youtube/.test(f.url()));
        await page.screenshot({ path: path.join(SHOTS, `play-${cid}-1440.png`) });
        t(`youtube-${cid}`, `/courses/${cid}/play as demo-learner: YouTube iframe loads, no CSP block`, frames.length ? 'iframe' : 'none', blocked.length === 0 && (frames.length === 0 || yt.length > 0), `iframes=${frames.join(',')} ytFrames=${yt.map((f) => f.url().slice(0, 60)).join(',')} blocked=${blocked.join(' || ')}`);
        await ctx.close();
        if (frames.length) break;
    }
    // admin media list four states via interception
    {
        const states = [['loading', (route) => new Promise(() => {})], ['empty', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }) })],
            ['error', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'x' } }) })]];
        for (const [name, handler] of states) {
            const ctx = await ctxFor({ user: 'demo-admin', reducedMotion: 'reduce' });
            const page = await ctx.newPage();
            await page.route(/\/api\/admin\/media\/items(\?|$)/, handler);
            await page.goto(`${BASE}/admin-dashboard/media`, { waitUntil: 'domcontentloaded', timeout: 90000 });
            await page.waitForTimeout(name === 'loading' ? 2500 : 3500);
            const info = await page.evaluate(() => ({ text: document.body.innerText.slice(0, 2000), skeleton: !!document.querySelector('[class*="skeleton"],[class*="animate-pulse"],[aria-busy="true"]'), retry: [...document.querySelectorAll('button')].some((b) => /ลองใหม่|Retry|Try again/i.test(b.innerText)), headers: [...document.querySelectorAll('th')].map((x) => x.innerText.trim()).filter(Boolean).length }));
            await page.screenshot({ path: path.join(SHOTS, `admin-media-${name}-1440.png`) });
            const pass = name === 'loading' ? info.skeleton : name === 'empty' ? /ไม่พบ|ไม่มี/.test(info.text) : info.retry;
            t(`media-${name}`, `admin media list ${name} state`, name, pass, `skeleton=${info.skeleton} retry=${info.retry} th=${info.headers}`);
            await ctx.close();
        }
    }
}

/* ---------------------------------------------------------------- icons */
{
    const t = G('icons');
    for (const [p, type] of [['/favicon.ico', 'image/x-icon'], ['/icon.svg', 'image/svg+xml'], ['/apple-icon.png', 'image/png']]) {
        const r = await fetch(`${BASE}${p}`);
        const buf = Buffer.from(await r.arrayBuffer());
        let note = `${buf.length} bytes`;
        if (p.endsWith('.png')) note += ` ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
        if (p.endsWith('.ico')) note += ` images=${buf.readUInt16LE(4)} first=${buf[6] || 256}x${buf[7] || 256}`;
        t(p, `GET ${p}`, r.status, r.status === 200 && (r.headers.get('content-type') || '').startsWith(type), `${r.headers.get('content-type')} ${note}`);
    }
}

await browser.close();
saveResults('ui');

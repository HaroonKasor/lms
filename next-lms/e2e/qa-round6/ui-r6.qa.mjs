/*
 * QA round 5: light UI regression on the new pages (Playwright). For each page at 1440 and 390:
 * HTTP status, console errors, horizontal overflow at 390, screenshot. Plus the four list states on
 * /books (content / empty / error / loading) and the reader's progress PUTs (what the UI sends).
 * Run from next-lms/:  QA_TAG=r5 node e2e/qa-round5/ui-r5.qa.mjs [outDir]
 *   PW_CHROMIUM=<chrome.exe> if the bundled Playwright revision is missing.
 * Creates two qa-r5 learners (one with a book open); read-only otherwise.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { BASE, check, note, summary, session } from '../qa-round2/lib.mjs';
import { makeR4Learner } from '../qa-round4/users.mjs';
import { withDb } from '../qa-round2/db.mjs';

const OUT = process.argv[2] || path.join('e2e', 'qa-round5', 'out');
fs.mkdirSync(OUT, { recursive: true });
const learner = await makeR4Learner('ui');
const admin = await session('demo-admin');
const bookId = (await withDb((c) => c.query("SELECT id FROM books WHERE status='published' AND visibility='public_learners' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1")))[0]?.id;
const cookieFor = (c) => { const [name, value] = c.split('='); return [{ name, value, url: BASE }]; };
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const PAGES = [
    ['anon', '/', 'landing'], ['anon', '/login', 'login'], ['anon', '/register', 'register'], ['anon', '/forgot-password', 'forgot'], ['anon', '/verify-email?status=ok', 'verify-ok'],
    ['learner', '/books', 'books'], ['learner', `/books/${bookId}`, 'book-reader'],
    ['admin', '/admin-dashboard', 'admin-home'], ['admin', '/admin-dashboard/question-bank', 'question-bank'], ['admin', '/admin-dashboard/report/learner-status', 'report-learner-status'],
    ['admin', '/admin-dashboard/report/audit-log', 'report-audit'], ['admin', '/admin-dashboard/report/certificate-report', 'report-certificates'],
    ['admin', '/admin-dashboard/report/audit-log', 'report-audit2'], ['learner', '/dashboard', 'learner-dashboard'], ['learner', '/my-courses', 'my-courses'], ['anon', '/courses/53', 'course-detail'],
];
try {
    for (const width of [1440, 390]) {
        for (const [who, route, name] of PAGES) {
            const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, locale: 'th-TH' });
            if (who !== 'anon') await ctx.addCookies(cookieFor(who === 'admin' ? admin : learner.cookie));
            const page = await ctx.newPage();
            const errors = [];
            page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 140)); });
            page.on('pageerror', (e) => errors.push(`pageerror ${String(e.message).slice(0, 140)}`));
            const puts = [];
            page.on('request', (r) => { if (r.method() === 'PUT' && /\/api\/books\/\d+\/progress/.test(r.url())) puts.push(r.postData()); });
            const res = await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => ({ status: () => `ERR ${e.message.slice(0, 40)}` }));
            await page.waitForTimeout(name === 'landing' ? 2500 : 1200);
            const status = res?.status?.();
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => -1);
            await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`) });
            const ignorable = errors.filter((e) => !/favicon|Download the React DevTools|\[Fast Refresh\]|webpack-hmr/i.test(e));
            check(`${name}@${width} status 200`, status === 200, `got ${status} url=${page.url().replace(BASE, '')}`);
            check(`${name}@${width} no console errors`, ignorable.length === 0, ignorable.slice(0, 3).join(' | '));
            if (width === 390) check(`${name}@390 no horizontal scroll`, overflow <= 0, `overflow=${overflow}px`);
            if (name === 'book-reader') {
                await page.waitForTimeout(2500);
                note(`reader progress PUTs on open (${width})`, JSON.stringify(puts));
            }
            await ctx.close();
        }
    }
    // four states on /books
    const BOOKS_LIST = /\/api\/books\?/;
    for (const [state, setup] of [['empty', (p) => p.route(BOOKS_LIST, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], page: 1, limit: 20, total: 0 }) }))],
        ['error', (p) => p.route(BOOKS_LIST, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'x' } }) }))],
        ['loading', (p) => p.route(BOOKS_LIST, () => new Promise(() => {}))]]) {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'th-TH' });
        await ctx.addCookies(cookieFor(learner.cookie));
        const page = await ctx.newPage();
        await setup(page);
        await page.goto(`${BASE}/books`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2500);
        const text = await page.evaluate(() => document.body.innerText);
        const busy = await page.locator('[aria-busy="true"], [role="status"], .animate-pulse').count();
        await page.screenshot({ path: path.join(OUT, `books-${state}-390.png`) });
        const ok = state === 'loading' ? busy > 0 : state === 'empty' ? /ไม่พบ|ยังไม่มี|ว่าง/.test(text) : /ผิดพลาด|ลองใหม่|ขัดข้อง|ไม่สำเร็จ/.test(text);
        check(`/books ${state} state rendered`, ok, `busy=${busy} text=${text.replace(/\s+/g, ' ').slice(0, 120)}`);
        await ctx.close();
    }
    // reader: page-flip sends exactly the visible page; a jump to the last page through the API is allowed (server pacing is in the section beacon)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies(cookieFor(learner.cookie));
    const page = await ctx.newPage();
    const puts = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && /\/api\/books\/\d+\/progress/.test(r.url())) puts.push(r.postData()); });
    await page.goto(`${BASE}/books/${bookId}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    const next = page.getByRole('button', { name: /ถัดไป|หน้าถัดไป|next/i }).first();
    if (await next.count()) { await next.click(); await page.waitForTimeout(2500); }
    note('reader PUT bodies after one "next" click', JSON.stringify(puts));
    await ctx.close();
} finally {
    await browser.close();
}
process.exit(summary() ? 1 : 0);

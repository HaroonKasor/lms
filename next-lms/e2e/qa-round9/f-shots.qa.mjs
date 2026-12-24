/*
 * QA round 9 / F: screenshots at 390 px and 1024 px (Thai) of the login errors and the
 * package player busy box. One headless browser, closed at the end.
 */
import { chromium } from 'playwright';
import { req, mkUserLoggedIn, mkCourse, enrol, OUT, TAG, BASE, RUN } from './lib.mjs';

const shots = `${OUT}/shots`;
const fsm = await import('node:fs');
fsm.mkdirSync(shots, { recursive: true });
const REUSE = Number(process.env.QA_F_COURSE || 0);
let courseId = REUSE, sectionId = null, pid = null, bind = { status: "reused" };
if (!REUSE) {
const admin = await mkUserLoggedIn('fadm', { roles: ['ADMIN'] });
courseId = await mkCourse({ extra: { authoring_type: 'CLASSROOM' } });
const s = await req('/api/courses/sections', { method: 'POST', cookie: admin.cookie, body: { courseId, name: `${TAG} บทที่ 1`, sectionType: 'lesson', status: 'active', isPublic: true } });
sectionId = Number(s.data?.section?.id);
const AP = '/api/admin/lesson-packages';
const pk = await req(AP, { method: 'POST', cookie: admin.cookie, body: { title: `${TAG} บทเรียน`, courseId } });
pid = Number(pk.data?.package?.id ?? pk.data?.id);
await req(`${AP}/${pid}/pages`, { method: 'POST', cookie: admin.cookie, body: { type: 'quiz', questions: [{ type: 'single', question: 'ข้อใดคือพยัญชนะตัวที่สอง', options: ['ก', 'ข'], correctAnswer: ['ข'], correctAnswers: ['ข'] }] } });
await req(`${AP}/${pid}/publish`, { method: 'POST', cookie: admin.cookie, body: {} });
bind = await req('/api/courses/sections', { method: 'PUT', cookie: admin.cookie, body: { id: sectionId, name: `${TAG} บทที่ 1`, lessonPackageId: pid } });
}
const L = await mkUserLoggedIn('fl');
await enrol(L.id, courseId);
console.log('fixture', { courseId, sectionId, pid, bind: bind.status });

const [cname, ...cv] = L.cookie.split(';')[0].split('=');
const BUSY = { error: { code: 'PROGRESS_BUSY', message: 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่' } };
const NETBUSY = { error: { code: 'RATE_LIMITED', message: 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่' } };
const out = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.QA_CHROME || 'C:/Users/Haroon/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe' });
try {
    for (const [w, h] of [[390, 844], [1024, 768]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'th-TH', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.195' } });
        const page = await ctx.newPage();
        const hscroll = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (!process.env.QA_F_SKIP_LOGIN) {
        // 1. real 401: unknown name + wrong password
        await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
        await page.locator('form input:not([type=checkbox]):not([type=password])').first().fill(`qa-r9-${RUN}-nobody`);
        await page.locator('form input[type=password]').fill('Wrong-pass-123');
        const [resp] = await Promise.all([page.waitForResponse((r) => r.url().includes('/api/auth/login')), page.locator('form button[type=submit]').click()]);
        await page.waitForTimeout(700);
        const toast1 = await page.locator('[data-sonner-toast], [role=status], [role=alert]').allInnerTexts();
        await page.screenshot({ path: `${shots}/login-wrong-${w}.png` });
        out.push({ shot: `login-wrong-${w}.png`, status: resp.status(), toast: toast1, hscroll: await hscroll() });
        // 2. mocked 429 network busy
        await page.route('**/api/auth/login', (route) => route.fulfill({ status: 429, contentType: 'application/json', headers: { 'Retry-After': '58' }, body: JSON.stringify(NETBUSY) }));
        await page.reload({ waitUntil: 'networkidle' });
        await page.locator('form input:not([type=checkbox]):not([type=password])').first().fill(`qa-r9-${RUN}-nobody`);
        await page.locator('form input[type=password]').fill('Wrong-pass-123');
        await page.locator('form button[type=submit]').click();
        await page.waitForTimeout(900);
        const toast2 = await page.locator('[data-sonner-toast], [role=status], [role=alert]').allInnerTexts();
        await page.screenshot({ path: `${shots}/login-netbusy-${w}.png` });
        out.push({ shot: `login-netbusy-${w}.png`, toast: toast2, hscroll: await hscroll() });
        await page.unroute('**/api/auth/login');
        }
        // 3. package player, answer always 409 PROGRESS_BUSY
        await ctx.addCookies([{ name: cname, value: cv.join('='), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
        let answerCalls = 0;
        await page.route('**/api/lesson-packages/*/answer', (route) => { answerCalls++; route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(BUSY) }); });
        await page.goto(`${BASE}/courses/${courseId}/${process.env.QA_F_PATH || 'learn'}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${shots}/player-normal-${w}.png` });
        const opt = page.getByText('ข', { exact: true }).first();
        if (await opt.count()) await opt.click().catch(() => {});
        const submit = page.locator('main button').filter({ hasText: /ตรวจ|ส่ง|คำตอบ/ }).first();
        if (await submit.count()) await submit.click().catch(() => {});
        await page.waitForTimeout(2500);
        const retry = await page.getByRole('button', { name: 'ลองใหม่' }).count();
        await page.screenshot({ path: `${shots}/player-busy-${w}.png`, fullPage: false });
        out.push({ shot: `player-busy-${w}.png`, answerCalls, retryButtons: retry, boxText: (await page.locator('main').innerText()).slice(0, 400), hscroll: await hscroll() });
        await ctx.close();
    }
} finally {
    await browser.close();
}
console.log(JSON.stringify(out, null, 1));
fsm.writeFileSync(`${OUT}/f-shots.json`, JSON.stringify(out, null, 1));

/*
 * QA phase 0 UI probe (Playwright, read-only).
 * Run from next-lms/ against a dev server:  node e2e/qa-phase0/ui-phase0.qa.mjs [http://localhost:3000] [outDir]
 * Checks: status codes for system pages, horizontal scroll at 390px, no stack traces in
 * the 500 page, dialog/drawer focus trap + Escape + focus return, and mobile menu drawers.
 * Screenshots go to outDir (default ./e2e/qa-phase0/out). Exit code 1 when any check fails.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] || 'http://localhost:3000';
const OUT = process.argv[3] || path.join('e2e', 'qa-phase0', 'out');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`); };

// PW_CHROMIUM lets you point at an already-installed Chromium when the bundled revision is missing.
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
try {
    for (const width of [1440, 390]) {
        const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, locale: 'th-TH' });
        const page = await ctx.newPage();
        for (const [route, expected] of [['/xyz', 404], ['/maintenance', 200], ['/dev/shells/boom', 500], ['/dev/ui', 200], ['/dev/shells', 200], ['/dev/shells/public', 200], ['/dev/shells/learner', 200], ['/dev/shells/admin', 200], ['/dev/shells/player', 200], ['/dev/shells/reader', 200], ['/dev/shells/states', 200], ['/dev/shells/nope', 404], ['/', 200], ['/courses', 200]]) {
            const res = await page.goto(BASE + route, { waitUntil: 'networkidle' }).catch((e) => ({ status: () => `ERR ${e.message.slice(0, 60)}` }));
            await page.waitForTimeout(400);
            const status = res?.status?.();
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => -1);
            const lang = await page.evaluate(() => document.documentElement.lang).catch(() => '');
            const name = `${route}@${width}`;
            check(`${name} status ${expected}`, status === expected, `got ${status}`);
            if (width === 390) check(`${name} no horizontal scroll`, overflow <= 0, `overflow=${overflow}px`);
            check(`${name} lang=th`, lang === 'th', `lang=${lang}`);
            if (route === '/dev/shells/boom' || route === '/xyz') {
                const visible = await page.evaluate(() => document.body.innerText);
                check(`${name} no stack trace / file paths in visible text`, !/at\s+\S+\s+\(|node_modules|[A-Z]:\\|\.js:\d+/.test(visible) || /nextjs-portal/.test(visible), `len=${visible.length}`);
                const hasHeading = await page.locator('h1').count();
                check(`${name} has an h1`, hasHeading > 0, `h1 count=${hasHeading}`);
            }
            await page.screenshot({ path: path.join(OUT, `${route.replace(/\//g, '_') || 'home'}-${width}.png`), fullPage: false });
        }

        // Overlays on /dev/ui
        await page.goto(`${BASE}/dev/ui`, { waitUntil: 'networkidle' });
        for (const label of ['เปลี่ยนหมวดหมู่', 'ย้ายผู้เรียน', 'ลบคอร์ส', 'ลบถาวรจากถังขยะ', 'ดูรายละเอียดผู้เรียน']) {
            // Several buttons share a label (button-variant demos); use the first enabled one that opens a dialog.
            const candidates = page.getByRole('button', { name: label, exact: true });
            const dialog = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();
            let open = false;
            for (let i = 0; i < await candidates.count() && !open; i += 1) {
                const trigger = candidates.nth(i);
                if (await trigger.isDisabled() || (await trigger.getAttribute('aria-disabled')) === 'true') continue;
                await trigger.scrollIntoViewIfNeeded();
                await trigger.focus();
                await page.keyboard.press('Enter');
                await page.waitForTimeout(500);
                open = (await dialog.count()) > 0;
            }
            check(`overlay "${label}"@${width} opens with keyboard`, Boolean(open));
            if (!open) continue;
            const focusInside = await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].pop(); return Boolean(d && d.contains(document.activeElement)); });
            check(`overlay "${label}"@${width} moves focus inside`, focusInside);
            let escaped = false;
            for (let i = 0; i < 25; i += 1) {
                await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
                const inside = await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].pop(); return Boolean(d && d.contains(document.activeElement)); });
                if (!inside) { escaped = true; break; }
            }
            for (let i = 0; i < 15 && !escaped; i += 1) {
                await page.keyboard.press('Tab');
                escaped = !(await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].pop(); return Boolean(d && d.contains(document.activeElement)); }));
            }
            check(`overlay "${label}"@${width} traps Tab/Shift+Tab`, !escaped);
            const modal = await dialog.getAttribute('aria-modal');
            const labelled = Boolean(await dialog.getAttribute('aria-labelledby')) || Boolean(await dialog.getAttribute('aria-label'));
            check(`overlay "${label}"@${width} aria-modal + label`, modal === 'true' && labelled, `aria-modal=${modal} labelled=${labelled}`);
            await page.screenshot({ path: path.join(OUT, `overlay-${label}-${width}.png`) });
            await page.keyboard.press('Escape');
            await page.waitForTimeout(400);
            const closed = !(await dialog.isVisible().catch(() => false));
            check(`overlay "${label}"@${width} closes on Escape`, closed);
            const returned = await page.evaluate((l) => document.activeElement?.textContent?.includes(l), label);
            check(`overlay "${label}"@${width} returns focus to trigger`, Boolean(returned), `active=${await page.evaluate(() => document.activeElement?.tagName + ':' + (document.activeElement?.textContent || '').slice(0, 30))}`);
        }

        // Mobile menu drawers in shells
        if (width === 390) {
            for (const shell of ['public', 'learner', 'admin']) {
                await page.goto(`${BASE}/dev/shells/${shell}`, { waitUntil: 'networkidle' });
                const btn = page.locator('button[aria-label="เปิดเมนู"]').first();
                if (!(await btn.count())) { check(`shell ${shell}@390 menu button exists`, false); continue; }
                await btn.focus();
                await page.keyboard.press('Enter');
                await page.waitForTimeout(500);
                const drawer = page.locator('[role="dialog"]:visible').last();
                const open = (await drawer.count()) > 0;
                check(`shell ${shell}@390 menu drawer opens`, Boolean(open));
                if (!open) continue;
                let escaped = false;
                for (let i = 0; i < 30 && !escaped; i += 1) {
                    await page.keyboard.press('Tab');
                    escaped = !(await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"]')].pop(); return Boolean(d && d.contains(document.activeElement)); }));
                }
                check(`shell ${shell}@390 drawer traps focus`, !escaped);
                await page.screenshot({ path: path.join(OUT, `shell-${shell}-drawer-390.png`) });
                await page.keyboard.press('Escape');
                await page.waitForTimeout(300);
                check(`shell ${shell}@390 drawer closes on Escape`, !(await drawer.isVisible().catch(() => false)));
                const expanded = await btn.getAttribute('aria-expanded');
                const focusBack = await page.evaluate(() => document.activeElement?.getAttribute('aria-expanded') !== null);
                check(`shell ${shell}@390 focus returns to menu button`, focusBack, `aria-expanded=${expanded}`);
            }
        }
        await ctx.close();
    }
} finally {
    await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed; screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);

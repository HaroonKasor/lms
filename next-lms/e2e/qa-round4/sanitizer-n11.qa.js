/** @jest-environment node */
/*
 * QA round 4: N11 — sanitizeMarkdown bypass corpus. Vectors from the OWASP XSS Filter Evasion
 * Cheat Sheet (https://cheatsheetseries.owasp.org/cheatsheets/XSS_Filter_Evasion_Cheat_Sheet.html):
 * entity-encoded schemes (decimal/hex/no semicolon/zero padded), tab/newline/CR inside the scheme,
 * leading control chars, case, data:/vbscript:, unclosed/nested tags, SVG; plus CommonMark-specific
 * forms (reference definitions inside block quotes / lists, nested parentheses, angle destinations).
 * The sanitised Markdown is rendered with the CommonMark reference parser (commonmark.js, no safe
 * mode) to see what a typical renderer would emit. Set COMMONMARK_PATH to a folder containing
 * node_modules/commonmark (e.g. `npm i commonmark@0.31.2` in a scratch folder).
 * Run: COMMONMARK_PATH=<dir> node node_modules/jest/bin/jest.js --runInBand --testMatch "**\/e2e/qa-round4/sanitizer-n11.qa.js"
 */
import path from 'node:path';
import { sanitizeMarkdown } from '@/lib/books/service';

const VECTORS = [
    '[a](javascript:alert(1))', '[a](JaVaScRiPt:alert(1))', '[a]( javascript:alert(1))', '[a](\u000ejavascript:alert(1))',
    '[a](&#106;avascript:alert(1))', '[a](&#x6A;avascript:alert(1))', '[a](&#106avascript:alert(1))', '[a](&#0000106;avascript:alert(1))',
    '[a](java&#x09;script:alert(1))', '[a](java&#x0A;script:alert(1))', '[a](java&#x0D;script:alert(1))', '[a](javascript&colon;alert(1))',
    '[a](javascript%3Aalert(1))', '[a](%6Aavascript:alert(1))', '[a](<javascript:alert(1)>)', '[a](javascript:alert((1)))',
    '[a](javascript:alert(1) "t")', '[a](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)', '[a](vbscript:msgbox(1))',
    '![i](javascript:alert(1))', '![i](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)',
    '[a][r]\n\n[r]: javascript:alert(1)', '[a][r]\n\n> [r]: javascript:alert(1)', '[a][r]\n\n- [r]: javascript:alert(1)',
    '[a][r]\n\n[r]:\n  javascript:alert(1)', '[a][r]\n\n[r]: <javascript:alert(1)>', '<javascript:alert(1)>', '<JAVASCRIPT:alert(1)>',
    '<a href="javascript:alert(1)">x</a>', '<img src=x onerror=alert(1)', '<<script>script>alert(1)<</script>/script>', '<svg/onload=alert(1)>',
    '<SCRIPT/XSS SRC="http://x/x.js"></SCRIPT>', '<iframe src=javascript:alert(1)>', '<scr<script>ipt>alert(1)</script>',
    '[a](&amp;#106;avascript:alert(1))', '[a](java\u0000script:alert(1))', '[a](file:///etc/passwd)',
];

function loadCommonmark() {
    const dir = process.env.COMMONMARK_PATH;
    if (!dir) return null;
    return require(path.join(dir, 'node_modules', 'commonmark'));
}

test('sanitised Markdown never renders an unsafe link, image or raw HTML', () => {
    const cm = loadCommonmark();
    const failures = [];
    for (const v of VECTORS) {
        const out = sanitizeMarkdown(v);
        let html = '';
        if (cm) html = new cm.HtmlRenderer().render(new cm.Parser().parse(out));
        const hrefs = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
        const badUrl = hrefs.find((h) => { const c = decodeURIComponent(h).replace(/[\u0000- ]/g, ''); return /^(javascript|vbscript|data|file):/i.test(c); });
        const rawTag = /<(script|img|svg|iframe|a\s[^>]*href="javascript)/i.test(html) && !/^<p>|<a href="#"/.test(html) ? html.match(/<(script|img|svg|iframe)[^>]*>/i) : null;
        const ok = !badUrl && !rawTag && !/<script|onerror=|onload=/i.test(html.replace(/&lt;[^&]*&gt;/g, ''));
        console.log(`${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(v).slice(0, 60)} -> ${JSON.stringify(out).slice(0, 70)}${cm ? ` => ${html.trim().slice(0, 90)}` : ''}`);
        if (!ok) failures.push(v);
    }
    expect(failures).toEqual([]);
});

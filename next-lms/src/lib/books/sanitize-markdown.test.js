/** @jest-environment node */
// QA round 4 R4-6: CommonMark reference definitions are honoured inside any
// block container (spec 0.31.2 section 4.7), so their targets must be checked
// wherever they appear, not only at the start of a line.
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/books/access', () => ({ canReadBook: jest.fn() }));

import { sanitizeMarkdown } from '@/lib/books/service';

const definitions = [
    ['a list item', '- [r]: javascript:alert(1)'],
    ['a star list item', '* [r]: javascript:alert(1)'],
    ['a plus list item', '+ [r]: javascript:alert(1)'],
    ['an ordered item with a dot', '1. [r]: javascript:alert(1)'],
    ['an ordered item with a parenthesis', '12) [r]: javascript:alert(1)'],
    ['a list item with wide padding', '-    [r]: javascript:alert(1)'],
    ['a list continuation line', '- intro\n\n  [r]: javascript:alert(1)'],
    ['a block quote', '> [r]: javascript:alert(1)'],
    ['a block quote without a space', '>[r]: javascript:alert(1)'],
    ['a quote inside a list', '- > [r]: javascript:alert(1)'],
    ['a list inside a quote', '> - [r]: javascript:alert(1)'],
    ['a destination on the next line', '- [r]:\n  javascript:alert(1)'],
    ['an angle-bracket destination', '- [r]: <javascript:alert(1)>'],
    ['a decimal character reference', '- [r]: &#106;avascript:alert(1)'],
    ['a hex character reference', '- [r]: &#x6A;avascript:alert(1)'],
    ['a named colon reference', '- [r]: javascript&colon;alert(1)'],
    ['a data: URL', '- [r]: data:text/html;base64,PHNjcmlwdD4='],
    ['an upper-case scheme', '1. [r]: JAVASCRIPT:alert(1)'],
];

test.each(definitions)('a definition in %s is neutralised', (_label, definition) => {
    const out = sanitizeMarkdown(`[a][r]\n\n${definition}`);
    expect(out).not.toMatch(/javascript|data:|&#x?[0-9a-f]+;?avascript|&colon;/i);
    // Either rewritten to "#", or (for <...>) dropped whole by the HTML pass.
    expect(out).toMatch(/\[r\]:(\s*#)?$/);
});

test('safe definitions and ordinary list text are left alone', () => {
    const text = '[a][r]\n\n- [r]: https://example.test/page\n- [x]: done\n1. [Step 1]: read the guide\n> [s]: /books/1';
    // Stored as plain characters (Phase 6 gap 6): a block quote keeps its '>'.
    expect(sanitizeMarkdown(text)).toBe(text);
});

describe('Phase 6 gap 6: Markdown is stored as plain characters, never as HTML entities', () => {
    test.each([
        ['a & b', 'a & b'],
        ['x < y and y > z', 'x < y and y > z'],
        ['<3 "quoted" it\'s', '<3 "quoted" it\'s'],
        ['> quote', '> quote'],
        ['**ตัวหนา** & [link](https://example.test/?a=1&b=2)', '**ตัวหนา** & [link](https://example.test/?a=1&b=2)'],
        ['&copy; 2026', '© 2026'],
    ])('%p is stored as %p', (input, stored) => {
        expect(sanitizeMarkdown(input)).toBe(stored);
    });

    test.each([
        '<script>alert(1)</script>hi',
        '&lt;script&gt;alert(1)&lt;/script&gt;hi',
        '&amp;lt;b&amp;gt;hi',
        '<b>hi</b>',
        '<img src=x onerror=alert(1)>hi',
    ])('no HTML tag survives in %p, even entity-written', (input) => {
        const out = sanitizeMarkdown(input);
        expect(out).not.toMatch(/<\/?[a-z!?][^>]*>/i);
        expect(out).not.toMatch(/&(?:amp|lt|gt|quot);/);
        expect(out).toContain('hi');
    });

    test('sanitising is idempotent: stored text sanitises to itself', () => {
        for (const input of ['a & b < c', '> q\n- [r]: https://x.test', '&lt;i&gt;x&lt;/i&gt; & y', '[a](javascript:alert(1)) & b']) {
            const once = sanitizeMarkdown(input);
            expect(sanitizeMarkdown(once)).toBe(once);
        }
    });
});

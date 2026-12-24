/* QA round 7: adversarial inputs for safeHref (src/components/ui/RichText.jsx) and rendered Markdown links.
 * Run: npx jest --rootDir . e2e/qa-round7/safehref.qa.test.jsx */
import { render } from '@testing-library/react';
import { Markdown, safeHref } from '@/components/ui/RichText';

const BAD = ['/\\evil.example', '\\\\evil.example', '/\\/evil.example', '/%5Cevil.example', '/%5cevil.example', '/%2F%2Fevil.example', '//evil.example', '///evil.example', ' //evil.example',
    '/\t/evil.example', '/\n/evil.example', '\u0000javascript:alert(1)', 'java\tscript:alert(1)', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x',
    'https:evil.example', 'http:/evil.example', 'https:\\\\evil.example', '/　/evil.example', '/／evil.example', '/.\\evil.example', '/x/../\\evil.example', 'https://', null, 5, ['/'], { toString: () => '/x' }];
const GOOD = ['/courses/46', '/help?q=a#b', '#top', 'https://example.org/a', 'mailto:a@b.c', 'tel:+6621234567'];

describe('QA r7 safeHref', () => {
    test.each(BAD.map((v) => [JSON.stringify(v), v]))('rejects %s', (_, v) => {
        const out = safeHref(v);
        // Acceptable: null, or a value that still resolves on our own origin.
        if (out !== null) expect(new URL(out, 'https://app.example/base/').origin).toBe('https://app.example');
    });
    test.each(GOOD)('keeps %s', (v) => expect(safeHref(v)).toBe(v));
    test('rendered markdown links stay on-site', () => {
        const { container } = render(<Markdown>{'[a](/\\evil.example) [b](javascript:alert(1)) [c](/%5Cevil.example) [d](https:evil.example)'}</Markdown>);
        for (const a of container.querySelectorAll('a')) {
            const href = a.getAttribute('href');
            if (href) expect(new URL(href, 'https://app.example/').origin).toBe('https://app.example');
        }
    });
});

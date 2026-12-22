/** @jest-environment node */

import nextConfig from './next.config';

test('content has a same-origin, no-same-origin sandbox and the default rule excludes it', async () => {
    const rules = await nextConfig.headers();
    const content = rules.find((rule) => rule.source === '/content/:path*');
    const defaultRule = rules.find((rule) => rule.source === '/:path((?!content(?:/|$)).*)');
    const csp = content.headers.find((header) => header.key === 'Content-Security-Policy').value;
    expect(csp).toContain('sandbox');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("frame-ancestors 'self'");
    expect(defaultRule).toBeDefined();
});

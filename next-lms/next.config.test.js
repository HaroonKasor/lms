/** @jest-environment node */

import { pathToRegexp } from 'next/dist/compiled/path-to-regexp';
import nextConfig from './next.config';

// Use Next's path syntax and match options (build-custom-route.js).
// The headers() docs specify that the last matching header of a given key wins.
function lastMatchingRule(rules, pathname) {
    return rules.filter((rule) => pathToRegexp(rule.source, [], {
        strict: true, sensitive: false, delimiter: '/',
    }).test(pathname)).at(-1);
}

function cspOf(rule) {
    return rule?.headers.find(({ key }) => key.toLowerCase() === 'content-security-policy')?.value;
}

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

describe('security headers', () => {
    const originalEnvironment = process.env.NODE_ENV;
    afterEach(() => { Object.assign(process.env, { NODE_ENV: originalEnvironment }); });

    test.each(['development', 'production'])('keeps compatible script and stylesheet policies in %s', async (environment) => {
        Object.assign(process.env, { NODE_ENV: environment });
        const rules = await nextConfig.headers();
        const app = rules.find((rule) => rule.source.startsWith('/:path('));
        const headers = Object.fromEntries(app.headers.map(({ key, value }) => [key, value]));
        const policy = headers['Content-Security-Policy'];
        const script = policy.split('; ').find((entry) => entry.startsWith('script-src'));
        expect(script).toBe(environment === 'development' ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'");
        expect(policy).toContain("script-src-attr 'none'");
        expect(policy).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
        expect(policy).toContain("frame-src 'self' https: blob:");
        expect(nextConfig.poweredByHeader).toBe(false);
        for (const rule of rules) {
            expect(rule.headers.some(({ key }) => key === 'Strict-Transport-Security')).toBe(environment === 'production');
        }
        const packages = rules.find((rule) => rule.source === '/content/:path*');
        expect(packages.headers.find(({ key }) => key === 'Content-Security-Policy')?.value).toContain('sandbox allow-scripts');
    });
});


describe('uploaded content CSP precedence', () => {
    test.each([
        ['/api/uploads/image', '/api/uploads/:path*'],
        ['/api/course-covers/1/cover.png', '/api/course-covers/:path*'],
        ['/api/books/1/cover', '/api/books/:id/cover'],
        ['/api/books/1/file', '/api/books/:id/file'],
        ['/api/lesson-packages/1/images/11111111-1111-1111-1111-111111111111.png', '/api/lesson-packages/:id/images/:path*'],
        ['/api/media/stream/1', '/api/media/stream/:path*'],
        ['/api/admin/certificate-templates/1/images/background', '/api/admin/certificate-templates/:id/images/:path*'],
        ['/uploads/2026/image.png', '/uploads/:path*'],
    ])('%s has the sandbox CSP in its last matching rule', async (pathname, source) => {
        const rules = await nextConfig.headers();
        const rule = lastMatchingRule(rules, pathname);
        expect(rule?.source).toBe(source);
        expect(cspOf(rule)).toBe("default-src 'none'; sandbox");
    });

    test.each(['/', '/courses', '/login'])('%s retains the app CSP', async (pathname) => {
        const rules = await nextConfig.headers();
        const appRule = rules.find((rule) => rule.source === '/:path((?!content(?:/|$)).*)');
        expect(lastMatchingRule(rules, pathname)).toBe(appRule);
        expect(cspOf(appRule)).toContain("default-src 'self'");
        expect(cspOf(appRule)).not.toContain('sandbox');
    });
});


describe('temporary marketing redirects', () => {
    const cases = [
        ['/pricing', '/'],
        ['/home-courses', '/courses'],
        ['/my-learning', '/my-courses'],
        ['/learner-dashboard', '/dashboard'],
    ];

    test.each(cases)('%s redirects to %s with the query intact', async (source, destination) => {
        const { unstable_getResponseFromNextConfig } = await import('next/experimental/testing/server');
        const query = '?utm_source=legacy&sort=newest';
        const response = await unstable_getResponseFromNextConfig({
            url: `http://localhost${source}${query}`, nextConfig,
        });
        expect(response.status).toBe(307);
        expect(new URL(response.headers.get('location'), 'http://localhost').toString()).toBe(`http://localhost${destination}${query}`);
    });

    test.each(cases)('%s/ reaches %s after Next trailing-slash normalization', async (source, destination) => {
        const { unstable_getResponseFromNextConfig } = await import('next/experimental/testing/server');
        const query = '?utm_source=legacy&sort=newest';
        const normalized = await unstable_getResponseFromNextConfig({
            url: `http://localhost${source}/${query}`, nextConfig,
        });
        expect(normalized.status).toBe(308);
        const url = new URL(normalized.headers.get('location'), 'http://localhost');
        expect(url.toString()).toBe(`http://localhost${source}${query}`);
        const response = await unstable_getResponseFromNextConfig({ url: url.toString(), nextConfig });
        expect(response.status).toBe(307);
        expect(new URL(response.headers.get('location'), 'http://localhost').toString()).toBe(`http://localhost${destination}${query}`);
    });
});

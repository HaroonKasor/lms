/** @jest-environment node */
/*
 * QA probe for MAINTENANCE_MODE and the proxy matcher (pure unit, no DB, no server).
 * Run: npx jest --runInBand --testMatch "**\/e2e/qa-phase0/maintenance-proxy.qa.js"
 * Each case logs its result; the test fails if any expectation in EXPECT is not met.
 */
jest.mock('@/lib/session', () => ({
    LOGOUT_MARKER_COOKIE_NAME: 'logout_marker',
    SESSION_COOKIE_NAME: 'session',
    verifySessionToken: jest.fn(async (token) => ({ learner: { uid: 1, role: 'learner' }, instructor: { uid: 2, role: 'instructor' }, admin: { uid: 3, role: 'admin' } }[token] || null)),
}));
import { NextRequest } from 'next/server';
import { config, proxy } from '@/proxy';

const req = (path, { method = 'GET', role } = {}) => new NextRequest(`http://localhost${path}`, { method, headers: role ? { cookie: `session=${role}` } : {} });
const matcher = new RegExp(`^${config.matcher[0]}$`);

test('maintenance mode matrix', async () => {
    const saved = { mode: process.env.MAINTENANCE_MODE, until: process.env.MAINTENANCE_UNTIL };
    const failures = [];
    const check = (label, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label} :: ${detail}`); if (!ok) failures.push(label); };
    try {
        process.env.MAINTENANCE_MODE = '1';
        process.env.MAINTENANCE_UNTIL = new Date(Date.now() + 90 * 1000).toISOString();
        for (const [path, role, method, expectStatus] of [
            ['/api/notes', 'learner', 'GET', 503],
            ['/api/notes', 'learner', 'HEAD', 503],
            ['/api/admin/questionnaires', 'instructor', 'GET', 503],
            ['/api/admin/questionnaires', 'admin', 'GET', 200],
            ['/dashboard', 'learner', 'GET', 503],
            ['/courses/53/learn', 'learner', 'GET', 503],
            ['/api/catalog/courses', null, 'GET', 503],
            ['/api/contact', null, 'POST', 503],
            ['/api/auth/register', null, 'POST', 503],
            ['/api/auth/forgot-password', null, 'POST', 503],
            ['/api/auth/resend-verification', null, 'POST', 503],
            ['/api/cron/transcripts', null, 'POST', 503],
            ['/maintenance', null, 'GET', 200],
            ['/login', null, 'GET', 200],
            ['/api/health', null, 'GET', 200],
        ]) {
            const res = await proxy(req(path, { method, role }));
            check(`${method} ${path} as ${role || 'anon'} -> ${expectStatus}`, res.status === expectStatus, `got ${res.status} retry-after=${res.headers.get('retry-after')}`);
        }
        const retry = Number((await proxy(req('/api/notes', { role: 'learner' }))).headers.get('retry-after'));
        check('Retry-After follows MAINTENANCE_UNTIL (~90s)', retry > 0 && retry <= 90, `retry-after=${retry}`);
        process.env.MAINTENANCE_MODE = 'true';
        check('MAINTENANCE_MODE=true is honoured (not only "1")', (await proxy(req('/api/notes', { role: 'learner' }))).status === 503, `got ${(await proxy(req('/api/notes', { role: 'learner' }))).status}`);
        // Paths that contain a dot never reach the proxy at all (matcher), so neither the
        // maintenance gate nor the login gate runs for them.
        for (const p of ['/courses/53.0/learn', '/api/notes/1.0', '/api/courses/53.0/questionnaire', '/admin-dashboard/learn/course/1.0']) {
            check(`proxy runs for dotted path ${p}`, matcher.test(p), `matcher ${matcher.test(p) ? 'matches' : 'SKIPS'}`);
        }
    } finally {
        if (saved.mode === undefined) delete process.env.MAINTENANCE_MODE; else process.env.MAINTENANCE_MODE = saved.mode;
        if (saved.until === undefined) delete process.env.MAINTENANCE_UNTIL; else process.env.MAINTENANCE_UNTIL = saved.until;
    }
    expect(failures).toEqual([]);
});

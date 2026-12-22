/** @jest-environment node */
/*
 * QA round 2: maintenance exemption must not cover API/page paths that merely END in ".<ext>".
 * Pure unit (no DB, no server). Run:
 *   node node_modules/jest/bin/jest.js --runInBand --testMatch "**\/e2e/qa-round2/maintenance-dotted.qa.js"
 */
jest.mock('@/lib/session', () => ({
    LOGOUT_MARKER_COOKIE_NAME: 'logout_marker',
    SESSION_COOKIE_NAME: 'session',
    verifySessionToken: jest.fn(async (token) => ({ learner: { uid: 1, role: 'learner' } }[token] || null)),
}));
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

test('dotted ids do not escape MAINTENANCE_MODE', async () => {
    process.env.MAINTENANCE_MODE = '1';
    const out = [];
    for (const [path, method] of [['/api/courses/53.0', 'GET'], ['/api/paths/1.0', 'GET'], ['/api/notes/41.0', 'PATCH'], ['/api/course-reviews/1.0', 'DELETE'], ['/api/notes', 'GET'], ['/courses/53.0', 'GET'], ['/api/enrollments/1.0/cancel', 'POST']]) {
        const res = await proxy(new NextRequest(`http://localhost${path}`, { method, headers: { cookie: 'session=learner' } }));
        const status = res?.status ?? 'next()';
        console.log(`${status === 503 ? 'PASS' : 'FAIL'} ${method} ${path} -> ${status}`);
        out.push([path, status]);
    }
    delete process.env.MAINTENANCE_MODE;
    expect(out.filter(([, s]) => s !== 503)).toEqual([]);
});

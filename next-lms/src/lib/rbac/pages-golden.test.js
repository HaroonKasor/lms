/** @jest-environment node */
// RBAC phase 1c: golden baseline of today's ADMIN PAGE decisions, per page ×
// actor, at two layers: the real proxy page gate, and the page guards read
// from source (requireStaff / requireAdminPage / requireAdminOnlyAccess in the
// page and its layouts). Regenerate on purpose only:
//   UPDATE_RBAC_GOLDEN=1 npx jest src/lib/rbac/pages-golden
jest.mock('@/lib/session', () => {
    const actual = jest.requireActual('@/lib/session');
    const tokens = { learner: { uid: 101, role: 'learner' }, pendingLearner: { uid: 102, role: 'learner' }, instructorOwner: { uid: 103, role: 'instructor' }, otherInstructor: { uid: 104, role: 'instructor' }, admin: { uid: 105, role: 'admin' } };
    return { ...actual, verifySessionToken: jest.fn(async (token) => tokens[token] || null) };
});
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })), clearRateLimitKey: jest.fn() }));

import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { ACTORS, samplePath } from './golden-support';
import { guardDecision, guardsFor, listAdminPages } from './pages-support';
import { proxy } from '@/proxy';

const FIXTURE = path.join(__dirname, '__fixtures__', 'pages-golden.json');
export const PAGE_ROLE_OF = { anonymous: null, learner: 'learner', pendingLearner: 'learner', instructorOwner: 'instructor', otherInstructor: 'instructor', admin: 'admin' };

async function proxyDecision(page, actor) {
    const response = await proxy(new NextRequest(`http://localhost${samplePath(page)}`, { headers: actor === 'anonymous' ? {} : { cookie: `lms_session=${actor}` } }));
    if (!response || response.headers.get('x-middleware-next') === '1') return 'next';
    const location = response.headers.get('location');
    return location ? `redirect:${new URL(location).pathname}` : String(response.status);
}

let matrix;
beforeAll(async () => {
    matrix = {};
    for (const { dir, page } of listAdminPages()) {
        const guards = guardsFor(dir);
        const cell = { guards: guards.map((g) => `${g.kind}(${g.roles.join('|')}) @ ${g.file}`), proxy: {}, guard: {} };
        for (const actor of ACTORS) {
            cell.proxy[actor] = await proxyDecision(page, actor);
            cell.guard[actor] = guardDecision(guards, PAGE_ROLE_OF[actor]);
        }
        matrix[page] = cell;
    }
    if (process.env.UPDATE_RBAC_GOLDEN === '1') fs.writeFileSync(FIXTURE, `${JSON.stringify(matrix, null, 1)}\n`.replace(/\n/g, '\r\n'));
});

test('today\'s admin page decisions equal the golden fixture (regenerate only on purpose)', () => {
    expect(matrix).toEqual(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
});

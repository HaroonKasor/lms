/** @jest-environment node */
// RBAC phase 1a: the GOLDEN MATRIX of today's access decisions, for every API
// route × method × actor, at two layers:
//   proxy   — the real src/proxy.js gate (token claim only, no DB);
//   handler — the real route handler with the real requireSession/session
//             loader, run against a database stub. The recorded value is the
//             status the handler answers BEFORE it touches the database
//             (401/403/400/404/...), or "pass" once it reaches the database
//             (= it got past every role gate that comes before data access).
// Shadow mode and the switch to can() must reproduce this baseline exactly.
// Regenerate on purpose only:  UPDATE_RBAC_GOLDEN=1 npx jest src/lib/rbac/golden
jest.mock('@/lib/session', () => {
    const actual = jest.requireActual('@/lib/session');
    const tokens = {
        learner: { uid: 101, role: 'learner', tv: 0 },
        pendingLearner: { uid: 102, role: 'learner', tv: 0 },
        instructorOwner: { uid: 103, role: 'instructor', tv: 0 },
        otherInstructor: { uid: 104, role: 'instructor', tv: 0 },
        admin: { uid: 105, role: 'admin', tv: 0 },
    };
    return { ...actual, verifySessionToken: jest.fn(async (token) => tokens[token] || null) };
});
jest.mock('@/lib/prisma', () => {
    const state = { touched: false, users: {} };
    globalThis.__rbacGoldenDb = state;
    const fail = () => { state.touched = true; throw Object.assign(new Error('DB_TOUCHED'), { code: 'DB_TOUCHED' }); };
    const model = (name) => new Proxy({}, {
        get: (_, op) => async (args) => {
            // Only the session loader's own lookup is answered (no select/include).
            if (name === 'user' && op === 'findUnique' && args && !args.select && !args.include) {
                const user = state.users[Number(args.where?.id)];
                if (user) return user;
            }
            return fail();
        },
    });
    const db = new Proxy({}, {
        get: (_, key) => {
            if (typeof key === 'symbol' || key === 'then') return undefined;
            if (String(key).startsWith('$')) return async () => fail();
            return model(String(key));
        },
    });
    return { __esModule: true, default: db };
});
jest.mock('@/generated/prisma-v2/client', () => ({
    Prisma: { DbNull: 'DbNull', JsonNull: 'JsonNull', AnyNull: 'AnyNull', sql: (...a) => a, join: (...a) => a, raw: (x) => x, empty: '', Decimal: class Decimal {} },
    PrismaClient: class PrismaClient {},
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ...jest.requireActual('@/lib/server/enterprise-context'),
    ensureDefaultOrganization: jest.fn(async () => 1),
    listUserRoleCodes: jest.fn(async (userId) => globalThis.__rbacGoldenDb.users[Number(userId)]?.roles || []),
}));
jest.mock('@/lib/server/rate-limit', () => ({
    takeRateLimitToken: jest.fn(() => ({ allowed: true, remaining: 99, retryAfterSeconds: 0 })),
    clearRateLimitKey: jest.fn(),
}));
jest.mock('@/lib/server/admin-audit', () => ({ ...jest.requireActual('@/lib/server/admin-audit'), writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/mailer');

import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { ACTORS, compareToGolden, HTTP_METHODS, listApiRoutes, sampleParams, samplePath } from './golden-support';

const FIXTURE = path.join(__dirname, '__fixtures__', 'golden.json');
const USERS = {
    101: ['LEARNER'], 102: ['LEARNER'], 103: ['INSTRUCTOR'], 104: ['INSTRUCTOR'], 105: ['ADMIN'],
};

function request(route, method, actor) {
    const headers = { 'content-type': 'application/json', 'user-agent': 'rbac-golden' };
    if (actor !== 'anonymous') headers.cookie = `lms_session=${actor}`;
    const init = { method, headers };
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) init.body = '{}';
    return new NextRequest(`http://localhost${samplePath(route)}`, init);
}

async function withTimeout(promise, ms = 4000) {
    let timer;
    try {
        return await Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), ms); })]);
    } finally { clearTimeout(timer); }
}

async function handlerDecision(handler, route, method, actor) {
    const state = globalThis.__rbacGoldenDb;
    state.touched = false;
    try {
        const response = await withTimeout(handler(request(route, method, actor), { params: Promise.resolve(sampleParams(route)) }));
        if (state.touched) return 'pass';
        if (response === 'timeout') return 'timeout';
        return String(response?.status ?? 'none');
    } catch {
        return state.touched ? 'pass' : 'throw';
    }
}

async function proxyDecision(proxy, route, method, actor) {
    try {
        const response = await proxy(request(route, method, actor));
        if (!response) return 'next';
        if (response.headers.get('x-middleware-next') === '1') return 'next';
        if (response.headers.get('x-middleware-rewrite')) return 'rewrite';
        return String(response.status);
    } catch {
        return 'throw';
    }
}

/** Builds the matrix from the live code. Exported through the test only. */
async function captureMatrix() {
    await import('@/lib/prisma'); // runs the database-stub factory (it is lazy)
    const state = globalThis.__rbacGoldenDb;
    for (const [uid, roles] of Object.entries(USERS)) {
        state.users[uid] = { id: Number(uid), status: 'active', tokenVersion: 0, username: `golden-${uid}`, email: `golden-${uid}@example.test`, roles };
    }
    const { proxy } = await import('@/proxy');
    const matrix = {};
    for (const route of listApiRoutes()) {
        let mod;
        try {
            mod = await import(`@/app/api${route.replace(/^\/api/, '')}/route`);
        } catch (error) {
            matrix[route] = { importError: String(error?.message || error).slice(0, 200) };
            continue;
        }
        const entry = {};
        for (const method of HTTP_METHODS.filter((name) => typeof mod[name] === 'function')) {
            const cell = { proxy: {}, handler: {} };
            for (const actor of ACTORS) {
                cell.proxy[actor] = await proxyDecision(proxy, route, method, actor);
                cell.handler[actor] = await handlerDecision(mod[method], route, method, actor);
            }
            entry[method] = cell;
        }
        matrix[route] = entry;
    }
    return matrix;
}

let matrix;
beforeAll(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    matrix = await captureMatrix();
    if (process.env.UPDATE_RBAC_GOLDEN === '1') {
        fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
        fs.writeFileSync(FIXTURE, `${JSON.stringify(matrix, null, 1)}\n`.replace(/\n/g, '\r\n'));
    }
}, 600000);

afterAll(() => jest.restoreAllMocks());

test('every API route module imports in the capture harness', () => {
    const failed = Object.entries(matrix).filter(([, entry]) => entry.importError).map(([route, entry]) => `${route}: ${entry.importError}`);
    expect(failed).toEqual([]);
});

test('today\'s decisions equal the golden fixture (regenerate only on purpose)', () => {
    const golden = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
    expect(compareToGolden(golden, matrix)).toEqual([]);
});

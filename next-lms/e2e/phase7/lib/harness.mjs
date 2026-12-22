/*
 * Phase 7 test harness: test registration, assertions and the permission/page sweeps
 * driven by the reviewed RBAC golden matrices (src/lib/rbac/__fixtures__/*.json).
 */
import fs from 'node:fs';
import path from 'node:path';
import { req, session, errCode } from './core.mjs';

export class AssertionError extends Error {}

/** Register one test. meta: { expected, role, type, priority, steps, data, bug } */
export function t(id, title, run, meta = {}) { return { id, title, run, meta }; }

export function ok(cond, msg) { if (!cond) throw new AssertionError(msg); }
export function eq(actual, expected, label = 'value') {
    if (actual !== expected) throw new AssertionError(`${label}: expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
}
const brief = (r) => `${r.method} ${r.path} -> ${r.status} ${errCode(r) ?? ''} ${(r.text || '').replace(/\s+/g, ' ').slice(0, 160)}`;
/** Assert status and (optionally) coded error code. code may be a string, 'legacy:<text>' or null to skip. */
export function st(r, status, code) {
    const statuses = Array.isArray(status) ? status : [status];
    if (!statuses.includes(r.status)) throw new AssertionError(`expected ${statuses.join('|')}${code ? ` ${code}` : ''}; got ${brief(r)}`);
    if (code !== undefined && code !== null) {
        const actual = errCode(r);
        const codes = Array.isArray(code) ? code : [code];
        if (!codes.includes(actual)) throw new AssertionError(`expected code ${codes.join('|')}; got ${brief(r)}`);
    }
    return r;
}
/** Coded error envelope must not leak a stack trace or secrets. */
export function cleanError(r) {
    ok(!/at\s+\S+\s+\(|node_modules|prisma\.|SELECT\s|stack/i.test(r.text), `error body leaks internals: ${r.text.slice(0, 200)}`);
    ok(!/lms_session=|SESSION_SECRET|passwordHash/i.test(r.text), 'error body leaks a secret');
}

/* ---------- RBAC golden-driven sweeps ---------- */
const ROOT = process.cwd();
const GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lib/rbac/__fixtures__/golden.json'), 'utf8'));
const PAGES_GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lib/rbac/__fixtures__/pages-golden.json'), 'utf8'));
export const ACTOR_USER = { learner: 'demo-learner', pendingLearner: 'demo-reviewer', otherInstructor: 'demo-instructor', instructorOwner: 'demo-instructor', admin: 'demo-admin' };
export const samplePath = (route) => route.replace(/\[\.\.\.[^\]]+\]/g, 'x').replace(/\[[^\]]+\]/g, '1');

/** Expected live answer for an API route x method x actor according to the golden matrix. */
export function goldenExpect(route, method, actor) {
    const g = GOLDEN[route]?.[method];
    if (!g) return null;
    const proxy = g.proxy?.[actor];
    if (proxy && proxy !== 'next') return { layer: 'proxy', status: Number(proxy) };
    const handler = g.handler?.[actor];
    if (/^\d{3}$/.test(String(handler))) return { layer: 'handler', status: Number(handler) };
    return { layer: 'handler', status: null, value: handler };
}

/**
 * A live permission denial check. The request carries no valid body; a denial at the
 * proxy/handler gate happens before any data access, so it never mutates data.
 */
export function perm(id, method, route, actor, { title, path: concrete, body = {}, headers, bug } = {}) {
    const exp = goldenExpect(route, method, actor);
    const who = { anonymous: 'Anonymous', learner: 'Learner', pendingLearner: 'Pending learner', otherInstructor: 'Other instructor', admin: 'Admin' }[actor];
    const expectedText = exp?.status
        ? `HTTP ${exp.status}${exp.layer === 'proxy' ? ` (proxy gate, legacy body \`{ "error": "${exp.status === 401 ? 'Unauthorized' : 'Forbidden'}" }\`)` : ' (handler role gate)'}; no target data returned; matches RBAC golden matrix.`
        : `golden matrix has no gate denial (${exp?.value ?? 'n/a'})`;
    return t(id, title || `${method} ${route} denies ${who}`, async () => {
        ok(exp && exp.status, `golden matrix does not record a gate denial for ${method} ${route} ${actor} (${exp?.value})`);
        const cookie = actor === 'anonymous' ? undefined : await session(ACTOR_USER[actor]);
        const r = await req(concrete || samplePath(route), { method, cookie, headers, body: ['GET', 'HEAD', 'DELETE'].includes(method) ? undefined : body });
        st(r, exp.status);
        if (exp.layer === 'proxy') eq(r.data?.error, exp.status === 401 ? 'Unauthorized' : 'Forbidden', 'legacy body');
        ok(!r.data || r.data.id === undefined, 'denial body carries a record id');
    }, { bug, expected: expectedText, role: who, type: 'permission', steps: `${method} ${samplePath(route)} as ${who}` });
}

/** Admin page gate: anonymous -> /login?next=, learner -> /dashboard, staff -> render. */
export function pageGate(id, page, actor, { title } = {}) {
    const g = PAGES_GOLDEN[page];
    // Learner pages are not in the admin pages golden: the proxy sends anonymous visitors to /login.
    const proxy = g?.proxy?.[actor] ?? (actor === 'anonymous' ? 'redirect:/login' : undefined);
    const who = { anonymous: 'Anonymous', learner: 'Learner', otherInstructor: 'Other instructor', admin: 'Admin' }[actor];
    return t(id, title || `Page ${page} denies ${who}`, async () => {
        ok(proxy, `pages golden has no entry for ${page}`);
        const cookie = actor === 'anonymous' ? undefined : await session(ACTOR_USER[actor]);
        const r = await req(samplePath(page), { cookie });
        if (proxy.startsWith('redirect:')) {
            st(r, [307, 308]);
            const loc = new URL(r.headers.get('location'), 'http://x');
            eq(loc.pathname, proxy.slice('redirect:'.length), 'redirect target');
            if (actor === 'anonymous') eq(loc.searchParams.get('next'), samplePath(page), 'next param');
        } else {
            throw new AssertionError(`proxy lets ${actor} through (${proxy}); not a gate denial`);
        }
    }, { expected: `HTTP 307 redirect to \`${proxy?.replace('redirect:', '')}\`${actor === 'anonymous' ? ' with `next` set to the requested path' : ''}; page content is not rendered (pages golden matrix).`, role: who, type: 'UI permission' });
}

/** A page renders for an actor: 200, HTML, no Next error overlay / not-found. */
export function pageRenders(id, pagePath, actor, { title, text, status = 200, bug } = {}) {
    const who = { anonymous: 'Anonymous', learner: 'Learner', otherInstructor: 'Instructor', admin: 'Admin' }[actor];
    return t(id, title || `Page ${pagePath} renders for ${who}`, async () => {
        const cookie = actor === 'anonymous' ? undefined : await session(ACTOR_USER[actor]);
        const r = await req(pagePath, { cookie });
        // A streamed page that calls notFound() after its shell was flushed keeps HTTP 200 but renders
        // the not-found boundary (Next.js streaming); accept that only when the not-found UI is present.
        if (status === 404 && r.status === 200 && /NEXT_HTTP_ERROR_FALLBACK;404|ไม่พบหน้านี้/.test(r.text)) return;
        st(r, status);
        ok(/<html/i.test(r.text), 'not an HTML document');
        if (status === 200) ok(!/NEXT_NOT_FOUND|__next_error__|Application error/i.test(r.text), 'page rendered an error boundary');
        if (text) ok((Array.isArray(text) ? text : [text]).some((x) => r.text.includes(x)), `page text missing ${text}`);
    }, { bug, expected: status === 404 ? 'HTTP 404, or the streamed not-found boundary ("ไม่พบหน้านี้") when the page shell was already sent; no target data.' : `HTTP ${status}; HTML document rendered without an error boundary${text ? `; contains "${Array.isArray(text) ? text[0] : text}"` : ''}.`, role: who, type: status === 200 ? 'UI positive' : 'UI error' });
}

const WHO = { anonymous: 'Anonymous', learner: 'Learner', pendingLearner: 'Pending learner', otherInstructor: 'Instructor', instructorOwner: 'Instructor owner', admin: 'Admin' };
const cookieFor = async (actor) => (actor === 'anonymous' ? undefined : session(ACTOR_USER[actor]));
export const MISSING_ID = '999999999';
export const missingPath = (route) => route.replace(/\[\.\.\.[^\]]+\]/g, 'missing-x').replace(/\[(code|slug|name|file|org|image|slot|page)\]/g, (m, k) => (k === 'code' ? 'cert_missingmissingmissingmissingmissingmissing00' : k === 'page' ? MISSING_ID : `missing-${k}`)).replace(/\[[^\]]+\]/g, MISSING_ID);

/** GET a route as an actor: 200, JSON (unless opts.json === false), no secret-named keys; optional check(r). */
export function getOk(id, route, actor, { path: concrete, title, check, expected, json = true, status = 200, bug } = {}) {
    return t(id, title || `GET ${route} succeeds for ${WHO[actor]}`, async (ctx) => {
        const p = typeof concrete === 'function' ? await concrete(ctx) : (concrete || route);
        const r = await req(p, { cookie: await cookieFor(actor) });
        st(r, status);
        if (json) {
            ok(r.data !== null, `not JSON: ${r.text.slice(0, 80)}`);
            const leaked = (await import('./core.mjs')).secretKeys(r.data);
            ok(!leaked.length, `secret-named keys in response: ${leaked.slice(0, 3).join(', ')}`);
        }
        if (check) await check(r, ctx);
    }, { role: WHO[actor], type: 'positive', bug, steps: `GET ${typeof concrete === 'string' ? concrete : route} as ${WHO[actor]}`, expected: expected || `HTTP ${status}${json ? ' JSON' : ''}; no password/token/storage-path keys in the body.` });
}

/** A permitted actor asks for an absent target: HTTP 404 (optionally a specific code); no data. */
export function missing(id, method, route, actor, { path: concrete, body = {}, code, title, status = 404, expected, bug } = {}) {
    return t(id, title || `${method} ${route} reports missing resource`, async () => {
        const r = await req(concrete || missingPath(route), { method, cookie: await cookieFor(actor), body: ['GET', 'HEAD', 'DELETE'].includes(method) ? undefined : body });
        st(r, status, code);
        cleanError(r);
    }, { role: WHO[actor], type: 'error', bug, data: `absent id ${MISSING_ID} (or an unknown code/slug)`, expected: expected || `HTTP ${status}${code ? ` \`${code}\`` : ''}; the error body carries no target data or stack.` });
}

/**
 * Object-level (IDOR) check: a different staff user (ctx.s.other.cookie) requests a real target owned
 * by someone else. Path params are filled from ctx.s.ids ({ bankId, categoryId, ... }).
 */
export function idor(id, method, route, { title, body = {}, statuses = [403, 404], expected } = {}) {
    return t(id, title || `${method} ${route} denies Other instructor`, async (ctx) => {
        const ids = ctx.s.ids || {};
        const p = route.replace(/\[([^\]]+)\]/g, (m, k) => { if (ids[k] === undefined) throw new AssertionError(`no fixture id for ${k}`); return ids[k]; });
        const r = await req(p, { method, cookie: ctx.s.other.cookie, body: ['GET', 'HEAD', 'DELETE'].includes(method) ? undefined : body });
        st(r, statuses);
        cleanError(r);
        if (ctx.s.ownedMarker) ok(!r.text.includes(ctx.s.ownedMarker), 'denial leaks the owner data');
    }, { role: 'Other instructor', type: 'permission', data: 'a qa-p7 instructor who does not own the target; target created by demo-admin', expected: expected || `HTTP ${statuses.join(' or ')} (ownership check); the body carries none of the target data and nothing changes.` });
}

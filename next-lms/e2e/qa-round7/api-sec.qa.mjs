#!/usr/bin/env node
/*
 * QA round 7 — security fixes and Codex A–E API changes, live against QA_BASE (default :3005).
 * Run from next-lms/: node e2e/qa-round7/api-sec.qa.mjs
 * Creates qa-r7-* users/courses only and purges them at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    req, session, login, errCode, one, sql, randIp, rec, in_, saveResults, cleanup, mkUser, mkCourse, mkRound, mkSection,
    enrol, admin, PNG, QA_PW, RUN7, TAG7, trackUser, trackFile, OUT,
} from './lib.mjs';

const G = (g) => (id, what, r, pass, note) => rec(g, id, what, r, pass, note);
const UPLOAD_DIR = path.resolve('public/uploads/courses');

async function main() {
    const a = await admin();
    const demoI = await session('demo-instructor');
    const demoL = await session('demo-learner');
    const iA = await mkUser('INSTRUCTOR', 'ia');
    const iB = await mkUser('INSTRUCTOR', 'ib');
    const l1 = await mkUser('LEARNER', 'l');
    const adm2 = await mkUser('ADMIN', 'ad');

    // ------------------------------------------------------------ H1 image upload
    {
        const t = G('H1');
        const up = (cookie, bytes, name, type) => { const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name); return req('/api/uploads/image', { method: 'POST', cookie, form: fd }); };
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(document.domain)"><script>alert(1)</script></svg>');
        let r = await up(iA.cookie, svg, 'qa-r7.svg', 'image/png');
        t('svg-as-png', 'instructor POST /api/uploads/image svg bytes, type=image/png, name .svg', r, r.status === 400 && errCode(r) === 'IMAGE_CONTENT');
        r = await up(iA.cookie, svg, 'qa-r7.png', 'image/svg+xml');
        t('svg-type', 'svg bytes, type image/svg+xml, name .png', r, r.status === 400);
        const html = Buffer.from('<!doctype html><script>alert(1)</script>');
        r = await up(iA.cookie, html, 'x.html', 'text/html');
        t('html', 'html upload', r, r.status === 400);
        // polyglot: real PNG magic + trailing SVG/HTML
        const poly = Buffer.concat([PNG, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/><script>alert(2)</script>')]);
        r = await up(iA.cookie, poly, 'poly.svg', 'image/svg+xml');
        const polyName = r.data?.fileName;
        t('polyglot-accepted-as-png', 'PNG magic + <svg onload> trailer named .svg', r, r.status === 200 && /\.png$/.test(polyName || ''), `stored ${polyName}`);
        if (polyName) {
            trackFile(path.join(UPLOAD_DIR, polyName));
            const g = await req(`/api/uploads/image?file=${polyName}`, { cookie: demoL });
            t('polyglot-get', 'learner GET /api/uploads/image?file=<poly>.png', g,
                g.status === 200 && g.headers.get('content-type') === 'image/png' && g.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(g.headers.get('content-security-policy') || ''),
                `ct=${g.headers.get('content-type')} csp=${g.headers.get('content-security-policy')} cd=${g.headers.get('content-disposition')}`);
            const s = await req(`/uploads/courses/${polyName}`);
            t('polyglot-static', 'anonymous GET /uploads/courses/<poly>.png (static)', s,
                s.status === 404 || (s.headers.get('content-type') === 'image/png' && s.headers.get('x-content-type-options') === 'nosniff'),
                `ct=${s.headers.get('content-type')} nosniff=${s.headers.get('x-content-type-options')} csp=${(s.headers.get('content-security-policy') || '').slice(0, 40)}`);
            const anon = await req(`/api/uploads/image?file=${polyName}`);
            t('get-anon', 'anonymous GET /api/uploads/image', anon, anon.status === 401);
        }
        r = await up(demoL, PNG, 'a.png', 'image/png');
        t('learner', 'learner POST upload', r, r.status === 403);
        r = await up(null, PNG, 'a.png', 'image/png');
        t('anon', 'anonymous POST upload', r, r.status === 401);
        r = await up(iA.cookie, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 10)]), 'big.png', 'image/png');
        t('oversize', '5 MB + 1 KB PNG', r, in_(r.status, [413]), `code ${errCode(r)}`);
        for (const f of ['../../.env.local', '..%2F..%2F.env.local', 'x.svg', 'a b.png', '%00.png', '....//....//etc/passwd']) {
            const g = await req(`/api/uploads/image?file=${encodeURIComponent(f)}`, { cookie: demoL });
            t(`get-${f}`, `GET ?file=${f}`, g, in_(g.status, [400, 404]) || (g.status === 200 && /image\/(png|svg\+xml)/.test(g.headers.get('content-type') || '') && !/SESSION_SECRET|DATABASE_URL/.test(g.text)), `ct=${g.headers.get('content-type')}`);
        }
        const svgFallback = await req('/api/uploads/image?file=avatar-x.svg', { cookie: demoL });
        t('svg-fallback-headers', 'GET ?file=avatar-x.svg (static fallback SVG)', svgFallback,
            svgFallback.headers.get('content-type') !== 'image/svg+xml' || /sandbox/.test(svgFallback.headers.get('content-security-policy') || ''),
            `ct=${svgFallback.headers.get('content-type')} csp=${svgFallback.headers.get('content-security-policy')}`);
    }

    // ------------------------------------------------------------ H2 legacy course/section ownership
    const cAdm = await mkCourse({ instructorIds: [36] });
    const cA = await mkCourse({ cookie: iA.cookie, instructorIds: [iA.id] });
    const secA = await mkSection(cA.id, { cookie: iA.cookie });
    {
        const t = G('H2');
        let r = await req(`/api/courses/sections?courseId=${cAdm.id}`, { cookie: iB.cookie });
        t('get-other', 'instructor B GET /api/courses/sections?courseId=<admin course>', r, r.status === 403 && errCode(r) === 'COURSE_FORBIDDEN');
        r = await req(`/api/courses/sections?courseId=${cA.id}`, { cookie: iA.cookie });
        t('get-own', 'instructor A GET own sections', r, r.status === 200 && Array.isArray(r.data) && r.data.length === 1, `n=${r.data?.length}`);
        r = await req('/api/courses/sections', { method: 'POST', cookie: iB.cookie, body: { courseId: cA.id, name: 'x' } });
        t('post-other', 'instructor B POST section into A\'s course', r, r.status === 403);
        r = await req('/api/courses/sections', { method: 'PUT', cookie: iB.cookie, body: { id: secA.id, courseId: cA.id, name: 'pwned' } });
        t('put-other', 'instructor B PUT A\'s section', r, r.status === 403);
        r = await req('/api/courses/sections', { method: 'PUT', cookie: iB.cookie, body: { id: secA.id, courseId: 999999, name: 'pwned' } });
        t('put-other-bodycourse', 'instructor B PUT A\'s section with a fake body courseId', r, r.status === 403);
        r = await req(`/api/courses/sections?id=${secA.id}`, { method: 'DELETE', cookie: iB.cookie });
        t('delete-other', 'instructor B DELETE A\'s section', r, r.status === 403);
        r = await req(`/api/courses/sections?id=${secA.id}`, { method: 'POST', cookie: iB.cookie, headers: { 'x-http-method-override': 'DELETE', 'content-type': 'application/json' }, raw: '{}' });
        t('method-override', 'instructor B POST + X-HTTP-Method-Override: DELETE', r, r.status !== 200 && (await one('SELECT id FROM sections WHERE id=?', [secA.id])) != null, `code ${errCode(r)}`);
        r = await req(`/api/courses/sections/?courseId=${cA.id}`, { cookie: iB.cookie });
        t('trailing-slash', 'instructor B GET /api/courses/sections/ (trailing slash)', r, in_(r.status, [403, 308, 404]) && !(Array.isArray(r.data)), `loc=${r.headers.get('location')}`);
        r = await req(`/api/courses/sections?courseId=${cA.id}`, { method: 'HEAD', cookie: iB.cookie });
        t('head', 'instructor B HEAD sections', r, in_(r.status, [403, 405]));
        r = await req(`/api/courses/sections?courseId=${cA.id}`, { cookie: demoL });
        t('learner', 'learner GET sections', r, r.status === 403);
        r = await req(`/api/courses/sections?courseId=${cA.id}`);
        t('anon', 'anonymous GET sections', r, r.status === 401);
        r = await req('/api/courses', { method: 'PUT', cookie: iB.cookie, body: { id: cA.id, title: 'pwned' } });
        t('courses-put-other', 'instructor B PUT /api/courses {id:A course}', r, r.status === 403);
        r = await req(`/api/courses?id=${cA.id}`, { method: 'DELETE', cookie: iB.cookie });
        t('courses-delete-other', 'instructor B DELETE /api/courses?id=A course', r, r.status === 403);
        r = await req('/api/courses', { cookie: iB.cookie });
        const list = Array.isArray(r.data) ? r.data : (r.data?.courses || r.data?.items || []);
        t('courses-list-scope', 'instructor B GET /api/courses lists only own courses', r, r.status === 200 && !list.some((c) => Number(c.id) === cA.id || Number(c.id) === cAdm.id), `n=${list.length}`);
        const sp = JSON.stringify(r.data || '');
        t('P7-BUG-006-courses', 'GET /api/courses (instructor/admin) has no storagePath', r, !/storagePath|storage_path|filePath/.test(sp));
        const ra = await req('/api/courses', { cookie: a });
        t('P7-BUG-006-courses-admin', 'admin GET /api/courses has no storagePath', ra, ra.status === 200 && !/storagePath|storage_path|filePath/.test(ra.text), `len=${ra.text.length}`);
        for (const v of ['0', '-1', 'abc', '1abc', '999999999', '99999999999999999999', '1e3', '0x10', ' 5', '']) {
            const g = await req(`/api/courses/sections?courseId=${encodeURIComponent(v)}`, { cookie: iA.cookie });
            t(`courseId=${v}`, `GET sections courseId=${JSON.stringify(v)}`, g, v === '999999999' ? g.status === 404 : g.status === 400 || (v === ' 5' && in_(g.status, [400, 403, 404])), `code ${errCode(g)}`);
        }
        for (const v of [0, -1, 'abc', 1.5, true, [secA.id], { id: 1 }, null, 999999999, Number.MAX_SAFE_INTEGER + 2]) {
            const p = await req('/api/courses/sections', { method: 'PUT', cookie: iA.cookie, body: { id: v, name: 'x' } });
            t(`put-id=${JSON.stringify(v)}`, `PUT sections id=${JSON.stringify(v)}`, p, v === 999999999 ? p.status === 404 : p.status === 400, `code ${errCode(p)}`);
        }
        const bad = [['empty', ''], ['not-json', '{"a":'], ['null', 'null'], ['array', '[]'], ['string', '"x"'], ['number', '7']];
        for (const [k, raw] of bad) {
            const p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, raw, headers: { 'content-type': 'application/json' } });
            t(`post-body-${k}`, `POST sections raw body ${k}`, p, in_(p.status, [400, 415]), `code ${errCode(p)} ${p.text.slice(0, 80)}`);
        }
        let p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, raw: 'courseId=1', headers: { 'content-type': 'text/plain' } });
        t('post-text-plain', 'POST sections text/plain', p, in_(p.status, [400, 415]), `code ${errCode(p)}`);
        p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: 'ก'.repeat(256) } });
        t('title-256', 'POST title 256 chars', p, p.status === 400 && errCode(p) === 'INVALID_TITLE');
        p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: '   ' } });
        t('title-blank', 'POST title blank', p, p.status === 400);
        p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: { toString: 1 } } });
        t('title-object', 'POST title object', p, p.status === 400);
        p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: "x'); DROP TABLE sections;--" } });
        t('title-sqlish', 'POST SQL-ish title stored literally', p, p.status === 200 && p.data?.section?.title === "x'); DROP TABLE sections;--");
        p = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, raw: JSON.stringify({ courseId: cA.id, name: 'x', pad: 'x'.repeat(2 * 1024 * 1024) }), headers: { 'content-type': 'application/json' } });
        t('body-2mb', 'POST 2 MB JSON body', p, in_(p.status, [400, 413]), `code ${errCode(p)}`);
    }

    // ------------------------------------------------------------ M1 X-Forwarded-For / per-account limiter
    {
        const t = G('M1');
        const victim = await mkUser('LEARNER', 'm1');
        const generic401 = (r) => r.status === 401 && errCode(r) === 'INVALID_CREDENTIALS' && !r.headers.get('retry-after');
        const failures = [];
        for (let i = 0; i < 5; i += 1) {
            failures.push(await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: victim.username, password: `wrong-${i}` } }));
        }
        t('rotating-xff', 'five wrong passwords from different IPs return the generic 401', { status: failures.map((r) => r.status).join(',') }, failures.every(generic401));
        const good = await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: victim.username, password: QA_PW } });
        t('locked-even-with-new-xff', 'correct password with a fresh IP while locked', good, generic401(good));
        const ev = await one("SELECT COUNT(*) n, COUNT(DISTINCT network_ref) d FROM login_events WHERE user_id=?", [victim.id]).catch(() => null);
        t('audit-networkref', 'login_events network refs for the spoofed attempts (info)', { status: ev ? 'db' : 'n/a' }, true, ev ? `events=${ev.n} distinctRefs=${ev.d} (dev: TRUSTED_PROXY_HOPS=1, no proxy, so the right-most XFF is trusted)` : 'no login_events columns');
        const multi = await req('/api/auth/login', { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4, 9.9.9.9' }, body: { username: `qa-r7-${RUN7}-nouser`, password: 'x' } });
        t('multi-entry', 'XFF "1.2.3.4, 9.9.9.9" unknown user', multi, in_(multi.status, [401, 429]));
    }

    // ------------------------------------------------------------ M2 / P7-BUG-001 logout revokes the session
    {
        const t = G('M2');
        const u = await mkUser('LEARNER', 'm2');
        const second = await login(u.username, QA_PW);
        const copied = u.cookie;
        let r = await req('/api/auth/me', { cookie: copied });
        t('me-before', 'GET /api/auth/me before logout', r, r.status === 200);
        r = await req('/api/auth/logout', { method: 'POST', cookie: copied });
        t('logout', 'POST /api/auth/logout', r, r.status === 200);
        r = await req('/api/auth/me', { cookie: copied });
        t('me-after', 'GET /api/auth/me with the copied cookie after logout (P7-BUG-001)', r, r.status === 401);
        r = await req('/api/auth/touch', { method: 'POST', cookie: copied });
        t('touch-after', 'POST /api/auth/touch with the copied cookie (M2)', r, r.status === 401 && !(r.setCookie || []).some((c) => /lms_session=[^;]{20,}/.test(c)));
        r = await req('/api/me/profile', { cookie: copied });
        t('profile-after', 'GET /api/me/profile with copied cookie', r, r.status === 401);
        r = await req('/dashboard', { cookie: copied });
        t('page-after', 'GET /dashboard page with the revoked cookie', r, in_(r.status, [307, 302, 303]) || !r.text.includes(u.username), `status ${r.status} loc=${r.headers.get('location')} containsUser=${r.text.includes(u.username)}`);
        r = await req('/api/auth/me', { cookie: second.cookie });
        t('other-session', 'second sign-in of the same user still valid (per-session logout)', r, r.status === 200);
        const tk = await req('/api/auth/touch', { method: 'POST', cookie: second.cookie });
        const renewed = (tk.setCookie || []).join(';').match(/lms_session=([^;\s,]+)/);
        t('touch-renew', 'touch on the live session', tk, tk.status === 200);
        if (renewed) {
            await req('/api/auth/logout', { method: 'POST', cookie: `lms_session=${renewed[1]}` });
            const old = await req('/api/auth/me', { cookie: second.cookie });
            t('renewed-sid-revokes-original', 'logout with the renewed token also revokes the pre-renewal token (same sid)', old, old.status === 401);
        }
        r = await req('/api/auth/logout', { method: 'GET', cookie: (await login(u.username, QA_PW)).cookie });
        t('logout-get', 'GET /api/auth/logout (L10, cross-site logout via GET)', r, in_(r.status, [405, 404]), `status ${r.status} (info)`);
        const rev = await one('SELECT COUNT(*) n FROM revoked_sessions WHERE user_id=?', [u.id]);
        t('revoked-rows', 'revoked_sessions rows for the user', { status: rev.n }, rev.n >= 2);
        const forged = await req('/api/auth/me', { cookie: `${copied.slice(0, -3)}abc` });
        t('tampered', 'tampered cookie', forged, forged.status === 401);
    }

    // ------------------------------------------------------------ P7-BUG-002 parallel user creation
    {
        const t = G('P7-002');
        const names = Array.from({ length: 6 }, (_, i) => `qa-r7-${RUN7}-par${i}`);
        const rs = await Promise.all(names.map((username) => req('/api/users', { method: 'POST', cookie: a, body: { username, email: `${username}@example.test`, password: QA_PW, fullName: 'par', role: 'LEARNER' } })));
        rs.forEach((r, i) => { if (r.data?.user?.id) trackUser({ id: r.data.user.id, username: names[i], email: `${names[i]}@example.test` }); });
        t('6-parallel', '6 parallel POST /api/users distinct', { status: rs.map((r) => r.status).join(',') }, rs.every((r) => r.status === 200 || (r.status === 409 && errCode(r))), rs.map((r) => errCode(r) || r.status).join(','));
        const dupName = `qa-r7-${RUN7}-dup`;
        const ds = await Promise.all(Array.from({ length: 4 }, () => req('/api/users', { method: 'POST', cookie: a, body: { username: dupName, email: `${dupName}@example.test`, password: QA_PW, role: 'LEARNER' } })));
        ds.forEach((r) => { if (r.data?.user?.id) trackUser({ id: r.data.user.id, username: dupName, email: `${dupName}@example.test` }); });
        const n = (await one('SELECT COUNT(*) n FROM users WHERE username=?', [dupName])).n;
        t('4-parallel-duplicate', '4 parallel POST /api/users same username', { status: ds.map((r) => r.status).join(',') }, n === 1 && ds.filter((r) => r.status === 200).length === 1 && ds.every((r) => in_(r.status, [200, 409])), `rows=${n} codes=${ds.map((r) => errCode(r) || r.status).join(',')}`);
    }

    // ------------------------------------------------------------ users API (Codex)
    {
        const t = G('users');
        let r = await req('/api/users?status=TRASH&pageSize=5', { cookie: a });
        t('trash-uppercase', 'GET /api/users?status=TRASH', r, r.status === 200 && (r.data?.items || r.data?.users || []).every((u) => u.deletedAt), `n=${(r.data?.items || r.data?.users || []).length}`);
        r = await req('/api/users?status=active&pageSize=3', { cookie: a });
        const items = r.data?.items || r.data?.users || [];
        t('deletedAt-key', 'active list items carry deletedAt:null', r, r.status === 200 && items.length > 0 && items.every((u) => 'deletedAt' in u && u.deletedAt === null));
        r = await req('/api/users?status=bogus', { cookie: a });
        t('bad-status', 'status=bogus', r, r.status === 400 && errCode(r) === 'INVALID_STATUS');
        r = await req('/api/users?pageSize=100000', { cookie: a });
        t('page-size', 'pageSize=100000', r, r.status === 400);
        r = await req(`/api/users?q=${encodeURIComponent("%' OR 1=1 --")}`, { cookie: a });
        t('q-sqlish', 'q=%\' OR 1=1 --', r, r.status === 200 && (r.data?.items || r.data?.users || []).length === 0, `n=${(r.data?.items || r.data?.users || []).length}`);
        r = await req('/api/users', { cookie: iA.cookie });
        t('instructor-list', 'instructor GET /api/users', r, r.status === 403);
        r = await req('/api/users', { method: 'POST', cookie: a, body: { username: `qa-r7-${RUN7}-pw`, email: `qa-r7-${RUN7}-pw@example.test`, password: 12345678901 } });
        t('password-number', 'POST password as number', r, r.status === 400 && errCode(r) === 'INVALID_PASSWORD');
        r = await req('/api/users', { method: 'POST', cookie: a, body: { username: `qa-r7-${RUN7}-pw`, email: `qa-r7-${RUN7}-pw@example.test`, password: [QA_PW] } });
        t('password-array', 'POST password as array', r, r.status === 400);
        r = await req('/api/users', { method: 'POST', cookie: a, body: { username: `qa-r7-${RUN7}-pw`, email: `qa-r7-${RUN7}-pw@example.test`, password: 'short' } });
        t('password-policy', 'POST weak password', r, r.status === 400, `code ${errCode(r)}`);
        r = await req(`/api/users?id=${l1.id}`, { method: 'PUT', cookie: a, body: { phone: '0812345678' } });
        const prof = await one('SELECT p.first_name f FROM user_profiles p WHERE p.user_id=?', [l1.id]).catch(() => null);
        t('partial-put', 'PUT only {phone} keeps name/role/status', r, r.status === 200 && r.data?.user?.role === 'LEARNER' && r.data?.user?.status === 'active' && /คิวเอ/.test(r.data?.user?.fullName || ''), `fullName=${r.data?.user?.fullName} role=${r.data?.user?.role} db=${prof?.f}`);
        const me = await req('/api/auth/me', { cookie: adm2.cookie });
        r = await req(`/api/users?id=${adm2.id}`, { method: 'PUT', cookie: adm2.cookie, body: { status: 'suspended' } });
        t('self-suspend', 'admin PUT self status=suspended', r, r.status === 400 && errCode(r) === 'CANNOT_SUSPEND_SELF', `me=${me.status}`);
        r = await req(`/api/users?id=${adm2.id}`, { method: 'PUT', cookie: adm2.cookie, body: { role: 'LEARNER' } });
        t('self-demote', 'admin PUT self role=LEARNER', r, r.status === 400 && errCode(r) === 'CANNOT_DEMOTE_SELF');
        r = await req(`/api/users?id=${adm2.id}`, { method: 'PUT', cookie: adm2.cookie, body: { isActive: false } });
        t('self-isActive-false', 'admin PUT self isActive=false', r, r.status === 400);
        r = await req(`/api/users?id=${adm2.id}`, { method: 'DELETE', cookie: adm2.cookie });
        t('self-delete', 'admin DELETE self', r, r.status === 400 && errCode(r) === 'CANNOT_DELETE_SELF');
        r = await req('/api/users?id=142', { method: 'PUT', cookie: a, body: { status: 'active' } });
        t('closed-reopen', 'PUT closed demo account to active', r, in_(r.status, [403, 409]), `code ${errCode(r)}`);
        for (const v of ['0', '-1', 'abc', '999999999', '1.5']) {
            const p = await req(`/api/users?id=${v}`, { method: 'PUT', cookie: a, body: { phone: '' } });
            t(`put-id-${v}`, `PUT /api/users?id=${v}`, p, v === '999999999' ? p.status === 404 : p.status === 400, `code ${errCode(p)}`);
        }
        r = await req(`/api/users?id=${l1.id}`, { method: 'PUT', cookie: iA.cookie, body: { role: 'ADMIN' } });
        t('instructor-escalate', 'instructor PUT learner role=ADMIN', r, r.status === 403);
        r = await req(`/api/users?id=${iA.id}`, { method: 'PUT', cookie: iA.cookie, body: { role: 'ADMIN' } });
        t('instructor-self-escalate', 'instructor PUT self role=ADMIN', r, r.status === 403);
    }

    // ------------------------------------------------------------ P7-BUG-007/008 assessments
    {
        const t = G('assess');
        const AS = '/api/admin/assessments';
        const subs = [['GET', 'skills'], ['GET', 'questions'], ['GET', 'results'], ['POST', 'reorder', { entity: 'skills', ids: [] }], ['POST', 'skills', { name: 'x' }],
            ['POST', 'questions', { skillId: 1, prompt: 'x', type: 'single' }], ['POST', 'options', { questionId: 1, label: 'x', score: 1 }], ['POST', 'level-rules', { skillId: 1, level: 'beginner', minScore: 0, maxScore: 1 }],
            ['POST', 'recommendations', { skillId: 1, level: 'beginner', courseId: 46 }], ['POST', 'publish', {}], ['POST', 'archive', {}], ['GET', ''], ['PATCH', '', { title: 'x' }], ['DELETE', '']];
        for (const id of ['999999999', '0', '-1', 'abc', '1e3', '99999999999999999999']) {
            for (const [m, sub, body] of subs) {
                const p = `${AS}/${id}${sub ? `/${sub}` : ''}`;
                const r = await req(p, { method: m, cookie: a, ...(body ? { body } : {}) });
                const okStatus = r.status === 404 ? errCode(r) === 'ASSESSMENT_NOT_FOUND' : r.status === 400;
                t(`${m}-${sub || 'root'}-${id}`, `${m} ${p}`, r, okStatus && r.status !== 500, `code ${errCode(r)}`);
            }
        }
        for (const [m, sub] of [['GET', 'skills'], ['POST', 'skills']]) {
            const r = await req(`${AS}/999999999/${sub}`, { method: m, cookie: iA.cookie, ...(m === 'POST' ? { body: { name: 'x' } } : {}) });
            t(`instructor-${m}-${sub}`, `instructor ${m} assessments sub-route`, r, r.status === 403);
            const an = await req(`${AS}/999999999/${sub}`, { method: m, ...(m === 'POST' ? { body: { name: 'x' } } : {}) });
            t(`anon-${m}-${sub}`, `anonymous ${m} assessments sub-route`, an, an.status === 401);
        }
        // a real qa-r7 assessment for child-not-found + P2002 mapping
        const slug = `qa-r7-${RUN7}`;
        const c = await req(AS, { method: 'POST', cookie: a, body: { slug, title: `${TAG7} assess`, estimatedMinutes: 5 } });
        t('create', 'POST /api/admin/assessments (qa-r7)', c, in_(c.status, [200, 201]), `code ${errCode(c)}`);
        const aid = c.data?.id ?? c.data?.assessment?.id;
        if (aid) {
            const dup = await req(AS, { method: 'POST', cookie: a, body: { slug, title: 'dup' } });
            t('dup-slug', 'POST duplicate slug', dup, dup.status === 400 || dup.status === 409, `code ${errCode(dup)}`);
            const par = await Promise.all(Array.from({ length: 3 }, () => req(AS, { method: 'POST', cookie: a, body: { slug: `${slug}-p`, title: 'p' } })));
            t('parallel-dup-slug', '3 parallel POST same slug', { status: par.map((r) => r.status).join(',') }, par.filter((r) => in_(r.status, [200, 201])).length === 1 && par.every((r) => r.status !== 500));
            const pid = par.find((r) => in_(r.status, [200, 201]))?.data;
            for (const [m, p, body] of [['PATCH', `skills/999999999`, { name: 'x' }], ['DELETE', 'skills/999999999'], ['PATCH', 'questions/999999999', { prompt: 'x' }], ['DELETE', 'options/999999999'], ['DELETE', 'level-rules/999999999'], ['DELETE', 'recommendations/999999999'],
                ['POST', 'skills', { name: 'x', sortOrder: 2 ** 31 }], ['POST', 'skills', { name: 'x', sortOrder: '1' }], ['POST', 'skills', { name: 'ก'.repeat(61) }], ['POST', 'reorder', { entity: 'skills', ids: ['abc'] }], ['POST', 'reorder', { entity: 'bogus', ids: [] }],
                ['POST', 'recommendations', { skillId: 999999999, level: 'beginner', courseId: 46 }], ['PATCH', '', { estimatedMinutes: '5' }], ['PATCH', '', { description: 5 }]]) {
                const r = await req(`${AS}/${aid}/${p}`.replace(/\/$/, ''), { method: m, cookie: a, ...(body ? { body } : {}) });
                t(`child-${m}-${p}-${JSON.stringify(body || {}).slice(0, 30)}`, `${m} ${AS}/<qa>/${p}`, r, in_(r.status, [400, 404]) && r.status !== 500, `code ${errCode(r)}`);
            }
            const sk = await req(`${AS}/${aid}/skills`, { method: 'POST', cookie: a, body: { name: 'qa skill' } });
            t('skill-create', 'POST skill', sk, sk.status === 201, `keys ${Object.keys(sk.data || {}).join(',')}`);
            await req(`${AS}/${aid}`, { method: 'DELETE', cookie: a });
            if (pid?.id || pid?.assessment?.id) await req(`${AS}/${pid.id ?? pid.assessment.id}`, { method: 'DELETE', cookie: a });
            const gone = await one('SELECT COUNT(*) n FROM assessments WHERE slug LIKE ?', [`${slug}%`]);
            t('assess-cleanup', 'qa-r7 assessments deleted', { status: gone.n }, gone.n === 0);
        }
    }

    // ------------------------------------------------------------ P7-BUG-010 / 011
    {
        const t = G('P7-010-011');
        let r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: a, body: { requestId: 999999999, decision: 'approved' } });
        t('cert-unknown', 'PATCH certificates requestId=999999999', r, r.status === 404 && errCode(r) === 'CERTIFICATE_REQUEST_NOT_FOUND');
        for (const v of [0, -1, 'abc', 1.5, null, '1', 1e20]) {
            r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: a, body: { requestId: v, decision: 'approved' } });
            t(`cert-id-${JSON.stringify(v)}`, `PATCH certificates requestId=${JSON.stringify(v)}`, r, in_(r.status, [400, 404]), `code ${errCode(r)}`);
        }
        r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: a, body: { requestId: 999999999, decision: 'bogus' } });
        t('cert-bad-decision', 'PATCH decision=bogus', r, r.status === 400, `code ${errCode(r)}`);
        r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: iA.cookie, body: { requestId: 999999999, decision: 'approved' } });
        t('cert-instructor', 'instructor PATCH certificates unknown id', r, in_(r.status, [403, 404]), `code ${errCode(r)}`);
        r = await req('/api/admin/courses/certificates', { method: 'PATCH', cookie: demoL, body: { requestId: 1, decision: 'approved' } });
        t('cert-learner', 'learner PATCH certificates', r, r.status === 403);
        r = await req('/api/admin/users/999999999/logins', { cookie: a });
        t('logins-unknown', 'GET /api/admin/users/999999999/logins', r, r.status === 404);
        for (const v of ['0', '-1', 'abc', '1.5', '99999999999999999999']) {
            r = await req(`/api/admin/users/${v}/logins`, { cookie: a });
            t(`logins-${v}`, `GET logins id=${v}`, r, in_(r.status, [400, 404]), `code ${errCode(r)}`);
        }
        r = await req(`/api/admin/users/${l1.id}/logins`, { cookie: a });
        t('logins-own', 'GET logins of a qa user', r, r.status === 200 && Array.isArray(r.data?.items) && r.data.items.length >= 1, `n=${r.data?.items?.length}`);
        r = await req(`/api/admin/users/${l1.id}/logins`, { cookie: iA.cookie });
        t('logins-instructor', 'instructor GET logins', r, r.status === 403);
        const purged = await one('SELECT id FROM users WHERE purged_at IS NOT NULL ORDER BY id LIMIT 1');
        if (purged) {
            r = await req(`/api/admin/users/${purged.id}/logins`, { cookie: a });
            t('logins-purged', 'GET logins of a purged user', r, in_(r.status, [404, 200]), `status ${r.status} code ${errCode(r)} (info)`);
        }
    }

    // ------------------------------------------------------------ cookie consent (M4)
    {
        const t = G('consent');
        const ip = randIp();
        const marker = `qa-r7-${RUN7}`;
        const post = (body, h = {}) => req('/api/cookie-consent', { method: 'POST', ip, body, headers: h });
        let r = await post({ consentId: `${marker}-ok`, choice: 'essential', source: 'banner_reject' });
        t('valid', 'POST consent valid', r, r.status === 200, `code ${errCode(r)}`);
        r = await post({ consentId: `${marker}`, source: '=1+1' });
        t('source-formula', 'POST source "=1+1"', r, r.status === 400 && errCode(r) === 'CONSENT_PAYLOAD_INVALID');
        r = await post({ consentId: `${marker}`, source: 'banner_reject', policyVersion: '@SUM(1+1)' });
        t('policy-formula', 'POST policyVersion "@SUM(1+1)"', r, r.status === 400);
        r = await post({ consentId: "=cmd|' /C calc'!A0", choice: 'all', source: 'banner_accept_all' });
        t('consentId-dde', 'POST consentId DDE payload (accepted, must be escaped in CSV)', r, r.status === 200);
        r = await post({ consentId: ' +HYPERLINK("http://evil.test","x")', choice: 'all', source: 'banner_accept_all' });
        t('consentId-leading-space', 'POST consentId " +HYPERLINK(...)"', r, r.status === 200);
        r = await post({ consentId: `${marker}-ts`, choice: 'all', source: 'banner_accept_all', timestamp: '=1+2' });
        t('timestamp-formula', 'POST timestamp "=1+2"', r, in_(r.status, [200, 400]));
        r = await post({ consentId: 'x'.repeat(65), source: 'banner_reject' });
        t('consentId-65', 'POST consentId 65 chars', r, r.status === 400);
        r = await post({ consentId: 5, source: 'banner_reject' });
        t('consentId-number', 'POST consentId number', r, r.status === 400);
        r = await post({ consentId: marker, source: 'banner_reject', categories: { analytics: 'yes' } });
        t('categories-string', 'POST categories.analytics "yes"', r, r.status === 400);
        r = await post({ consentId: marker, source: 'banner_reject', version: 1e20 });
        t('version-huge', 'POST version 1e20', r, r.status === 400);
        r = await post({ consentId: marker, source: 'banner_reject', choice: 'evil' });
        t('choice-bad', 'POST choice evil', r, r.status === 400);
        r = await post({ consent: [1] });
        t('consent-array', 'POST {consent:[1]}', r, r.status === 400);
        r = await req('/api/cookie-consent', { method: 'POST', ip, raw: JSON.stringify({ consentId: marker, pad: 'x'.repeat(5000) }), headers: { 'content-type': 'application/json' } });
        t('body-5kb', 'POST 5 KB body', r, in_(r.status, [400, 413]), `code ${errCode(r)}`);
        r = await req('/api/cookie-consent', { method: 'POST', ip, raw: 'null', headers: { 'content-type': 'application/json' } });
        t('body-null', 'POST body null', r, r.status === 400, `code ${errCode(r)} ${r.text.slice(0, 80)}`);
        r = await req('/api/cookie-consent', { method: 'POST', ip, raw: '{bad', headers: { 'content-type': 'application/json' } });
        t('body-bad-json', 'POST malformed JSON', r, r.status === 400);
        // rate limit: 30/min per IP
        const rl = [];
        const ip2 = randIp();
        for (let i = 0; i < 33; i += 1) rl.push((await req('/api/cookie-consent', { method: 'POST', ip: ip2, body: { consentId: `${marker}-rl`, source: 'banner_reject' } })).status);
        t('rate-limit', '33 POSTs from one IP in a minute', { status: rl.slice(-4).join(',') }, rl.includes(429) && rl.indexOf(429) === 30, `first 429 at #${rl.indexOf(429) + 1}`);
        const csv = await req('/api/admin/cookie-consent-logs?format=csv', { cookie: a });
        const lines = csv.text.split('\n');
        const dde = lines.find((l) => l.includes('cmd|'));
        const hyp = lines.find((l) => l.includes('HYPERLINK'));
        t('csv-escape', 'admin CSV export escapes the DDE/HYPERLINK consentIds', csv, csv.status === 200 && dde && dde.includes(`"'=cmd|`) && hyp && hyp.includes(`"'+HYPERLINK`), `dde=${dde?.slice(0, 80)} hyp=${hyp?.slice(0, 80)}`);
        t('csv-no-pii', 'CSV has no IP/user agent column', csv, !/User Agent|IP Address|requestedIp/i.test(lines[0] || ''), lines[0]?.slice(0, 120));
        const nonAdmin = await req('/api/admin/cookie-consent-logs?format=csv', { cookie: iA.cookie });
        t('csv-instructor', 'instructor CSV export', nonAdmin, nonAdmin.status === 403);
        const del = await sql("DELETE FROM cookie_consent_logs WHERE consent_id LIKE ? OR consent_id IN (?, ?)", [`${marker}%`, "=cmd|' /C calc'!A0", '+HYPERLINK("http://evil.test","x")']);
        t('consent-cleanup', 'delete qa-r7 consent rows', { status: del.affectedRows }, true, `deleted ${del.affectedRows}`);
    }

    // ------------------------------------------------------------ newsletter
    {
        const t = G('newsletter');
        const email = `qa-r7-${RUN7}-nl@example.test`;
        const ip = randIp();
        const r1 = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email } });
        const r2 = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email } });
        t('same-response', 'subscribe new vs existing email', r1, r1.status === r2.status && r1.text === r2.text, `${r1.status} ${r1.text.slice(0, 80)} || ${r2.status} ${r2.text.slice(0, 80)}`);
        const r3 = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email: `${'a'.repeat(310)}@example.test` } });
        t('long-email', 'email > 320 chars', r3, r3.status === 400);
        const r4 = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email: ['a@b.c'] } });
        t('array-email', 'email as array', r4, r4.status === 400);
        const r5 = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email: `qa-r7-${RUN7}-nl2@example.test`, source: '=1+1'.padEnd(200, 'x') } });
        const row = await one('SELECT source FROM newsletter_subscribers WHERE email=?', [`qa-r7-${RUN7}-nl2@example.test`]).catch(() => null);
        t('source-trim', 'source 200 chars stored ≤64', r5, r5.status === 200 && (!row || String(row.source).length <= 64), `stored len ${row?.source?.length}`);
        const del = await sql('DELETE FROM newsletter_subscribers WHERE email LIKE ?', [`qa-r7-${RUN7}%`]);
        t('nl-cleanup', 'delete qa-r7 subscribers', { status: del.affectedRows }, true);
    }

    // ------------------------------------------------------------ media admin (P7-BUG-006, L7, coded errors)
    {
        const t = G('media');
        let r = await req('/api/admin/media/items?pageSize=50', { cookie: a });
        t('items-no-filePath', 'admin GET /api/admin/media/items has no filePath', r, r.status === 200 && !/filePath|file_path|storagePath/.test(r.text), `len ${r.text.length}`);
        r = await req('/api/admin/media/items/41', { cookie: a });
        t('item-no-filePath', 'admin GET /api/admin/media/items/41 (MP4)', r, in_(r.status, [200, 404]) && !/filePath|file_path|storagePath|\.local-media|[A-Z]:\\\\/.test(r.text), `status ${r.status}`);
        r = await req('/api/admin/media/courses', { cookie: a });
        t('courses-no-filePath', 'admin GET /api/admin/media/courses', r, r.status === 200 && !/filePath|file_path/.test(r.text));
        r = await req('/api/media/stream/41', { cookie: iA.cookie, headers: { range: 'bytes=0-15' } });
        t('L7-instructor-other-mp4', 'qa instructor streams admin-owned MP4 41', r, in_(r.status, [403, 404]), `code ${errCode(r)} ct=${r.headers.get('content-type')}`);
        r = await req('/api/media/stream/41', { cookie: demoI, headers: { range: 'bytes=0-15' } });
        t('L7-demo-instructor', 'demo-instructor streams admin-owned MP4 41', r, in_(r.status, [403, 404]) || r.status === 206, `status ${r.status} code ${errCode(r)} (206 means linked course instructor)`);
        r = await req('/api/media/stream/41', { cookie: a, headers: { range: 'bytes=0-15' } });
        t('admin-stream', 'admin streams MP4 41', r, in_(r.status, [200, 206, 404]), `status ${r.status} ct=${r.headers.get('content-type')}`);
        for (const v of ['0', '-1', 'abc', '1.5', '99999999999999999999', '999999999']) {
            r = await req(`/api/admin/media/items/${v}`, { cookie: a });
            t(`item-id-${v}`, `GET media item ${v}`, r, v === '999999999' ? r.status === 404 : r.status === 400, `code ${errCode(r)}`);
            const d = await req(`/api/admin/media/categories/${v}`, { method: 'DELETE', cookie: a });
            t(`cat-del-${v}`, `DELETE media category ${v}`, d, in_(d.status, [400, 404]) && d.status !== 500, `code ${errCode(d)}`);
        }
        r = await req('/api/admin/media/items', { method: 'POST', cookie: a, body: { title: 5, youtubeId: 'abcdefghijk' } });
        t('item-title-number', 'POST media item title number', r, r.status === 400 && errCode(r), `code ${errCode(r)}`);
        r = await req('/api/admin/media/items', { method: 'POST', cookie: a, body: { title: 'x', youtubeId: 'abcdefghijk', durationSec: -5 } });
        t('item-duration', 'POST durationSec -5', r, r.status === 400, `code ${errCode(r)}`);
        r = await req('/api/admin/media/items', { method: 'POST', cookie: a, body: { title: 'x', youtubeId: "'; DROP--" } });
        t('item-youtube-bad', 'POST youtubeId SQL-ish', r, r.status === 400, `code ${errCode(r)}`);
        const cat = await req('/api/admin/media/categories', { method: 'POST', cookie: a, body: { name: `${TAG7} cat`, sortOrder: 1 } });
        t('cat-create', 'POST media category', cat, in_(cat.status, [200, 201]), `code ${errCode(cat)}`);
        const cid = cat.data?.id ?? cat.data?.category?.id;
        if (cid) {
            let x = await req(`/api/admin/media/categories/${cid}`, { method: 'PATCH', cookie: a, body: { name: 'x', sortOrder: -1 } });
            t('cat-sort-neg', 'PATCH sortOrder -1', x, x.status === 400, `code ${errCode(x)}`);
            x = await req(`/api/admin/media/categories/${cid}`, { method: 'PATCH', cookie: iA.cookie, body: { name: 'x' } });
            t('cat-instructor', 'instructor PATCH category', x, x.status === 403, `code ${errCode(x)}`);
            const audit = await req(`/api/admin/audit?pageSize=50`, { cookie: a });
            t('cat-audit', 'audit entry for media category create', audit, (audit.data?.items || []).some((e) => Number(e.entityId) === Number(cid) && /MEDIA/i.test(e.entity || '')), '');
            const d1 = await Promise.all([1, 2].map(() => req(`/api/admin/media/categories/${cid}`, { method: 'DELETE', cookie: a })));
            t('cat-double-delete', '2 parallel DELETE category', { status: d1.map((r2) => r2.status).join(',') }, d1.some((r2) => in_(r2.status, [200, 204])) && d1.every((r2) => r2.status !== 500), d1.map((r2) => errCode(r2) || r2.status).join(','));
        }
        const fd = new FormData(); fd.append('file', new Blob([Buffer.from('not an mp4')], { type: 'video/mp4' }), 'x.mp4'); fd.append('title', `${TAG7} bad`);
        r = await req('/api/admin/media/items/upload', { method: 'POST', cookie: a, form: fd });
        t('upload-not-mp4', 'POST upload non-MP4 bytes', r, r.status === 400 && !/filePath/.test(r.text), `code ${errCode(r)}`);
    }

    // ------------------------------------------------------------ P7-BUG-005 headers
    {
        const t = G('headers');
        for (const p of ['/', '/courses', '/about', '/api/health', '/login']) {
            const r = await req(p);
            const csp = r.headers.get('content-security-policy') || '';
            t(`hdr-${p}`, `GET ${p} headers`, r, !r.headers.get('x-powered-by') && /default-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp),
                `xpb=${r.headers.get('x-powered-by')} hsts=${r.headers.get('strict-transport-security')} nosniff=${r.headers.get('x-content-type-options')}`);
        }
        const h = await req('/api/health');
        t('health-leak', 'anonymous /api/health body (I2 info)', h, true, h.text.slice(0, 200));
    }

    console.log('\ncleanup…');
    const left = await cleanup();
    rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
    saveResults('api-sec');
}

main().catch(async (e) => { console.error('CRASH', e); try { await cleanup(); } catch (e2) { console.error('cleanup failed', e2.message); } saveResults('api-sec'); process.exit(1); });

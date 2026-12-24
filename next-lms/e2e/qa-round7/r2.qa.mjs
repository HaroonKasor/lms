#!/usr/bin/env node
/*
 * QA round 7, re-check after fixes (API): F1 login back-off, L1 logout, F2 media
 * coverPath allowlist, F3 late-bind backfill / self-heal / certificates, L2
 * sandbox CSP on user-file routes, proxy 429. Dev server QA_BASE (:3005) only.
 * Throwaway qa-r7-* fixtures, purged at the end. Never prints secrets.
 * Run from next-lms/:  node e2e/qa-round7/r2.qa.mjs [--no-cap]
 */
import './env.mjs';
import fs from 'node:fs';
import { envValue } from '../phase7/lib/core.mjs';
import path from 'node:path';
import {
    req, errCode, one, sql, randIp, rec, saveResults, in_, admin, mkUser, mkCourse, mkRound, mkSection, enrol, mkPackage, mkBook,
    bookUpload, PNG, cleanup, trackFile, onLate, TAG7, RUN7, QA_PW,
} from './lib.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const G = (g) => (id, what, r, pass, note = '') => rec(g, id, what, r, pass, note);
const NO_CAP = process.argv.includes('--no-cap');
const ONLY = (process.argv.find((x) => x.startsWith('--only=')) || '').slice(7);
const on = (k) => !ONLY || ONLY.split(',').includes(k);
const LOGIN = '/api/auth/login';
const lg = (username, password, ip = randIp(), headers = {}) => req(LOGIN, { method: 'POST', ip, headers, body: { username, password } });
const ra = (r) => r.headers?.get?.('retry-after');
const invalidCredentials = (r) => r.status === 401 && errCode(r) === 'INVALID_CREDENTIALS' && !ra(r);
const put = (cookie, body) => req('/api/courses/sections', { method: 'PUT', cookie, body });
const beacon = (cookie, sectionId, body = { watchedDelta: 0 }) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body });
const ans = (cookie, p, answer = ['ข']) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie, body: { pageId: p.quizPageId, answer } });
const enrId = async (userId, courseId) => (await one('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1', [userId, courseId]));
const lpRow = (enrollmentId, sectionId) => one('SELECT status FROM learning_progress WHERE enrollment_id=? AND section_id=?', [enrollmentId, sectionId]);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** Builds `target` recorded failures for one account, waiting out each back-off. */
async function failTo(username, target) {
    for (let n = 0; n < target; n += 1) {
        if (n >= 5) await sleep(1000 * 2 ** (n - 5) + 200);
        const r = await lg(username, `wrong-${n}`);
        if (!invalidCredentials(r)) throw new Error(`failTo ${r.status} ${errCode(r)}`);
    }
}

async function main() {
    const a = await admin();

    /* ============================================================ F1 login back-off */
    if (on('F1')) {
        const t = G('F1');
        const v = await mkUser('LEARNER', 'iss');
        const t0 = Date.now();
        await failTo(v.username, 10); // back-off now 2^5 = 32 s
        const built = Date.now() - t0;
        const base = v.username;
        const variants = {
            same: base,
            'same, victim from a fresh IP': base,
            accent: base.replace('qa-', 'qá-'),
            upper: base.toUpperCase(),
            email: v.email,
            'email upper': v.email.toUpperCase(),
            'email mixed': v.email[0].toUpperCase() + v.email.slice(1),
            'zero-width space': base.replace('qa-', 'q\u200ba-'),
            'zero-width joiner': base.replace('qa-', 'q\u200da-'),
            'soft hyphen': base.replace('qa-', 'q\u00ada-'),
            'full-width qa': base.replace('qa-', '\uff51\uff41-'),
            'full-width upper': base.replace('qa-', '\uff31\uff21-'),
            'turkish dotless ı': base.replace(/iss(\d+)$/, 'ıss$1'),
            'turkish dotted İ': base.replace(/iss(\d+)$/, 'İss$1'),
            'eszett ß': base.replace(/iss(\d+)$/, 'iß$1'),
            'spaces around': `  ${base}  `,
            'NBSP around': `\u00a0${base}\u00a0`,
            'ideographic space': `${base}\u3000`,
            'tab/newline': `\t${base}\n`,
            'trailing dot': `${base}.`,
        };
        for (const [name, u] of Object.entries(variants)) {
            const r = await lg(u, QA_PW);
            t(`locked-${name.replace(/[^a-z0-9]+/gi, '-')}`, `correct password while locked, spelling: ${name}`, r, invalidCredentials(r),
                `status ${r.status} ${errCode(r) || ''} retry-after ${ra(r) ?? '-'}`);
        }
        const elapsed = Date.now() - t0 - built;
        const still = await lg(base, QA_PW);
        t('still-locked', `lock still in force at the end of the battery (${Math.round(elapsed / 1000)} s after build-up)`, still, invalidCredentials(still), `code ${errCode(still)} retry-after ${ra(still)}`);

        // 35 wrong guesses across 7 accent spellings, fresh account, no waiting
        const v2 = await mkUser('LEARNER', 'bud');
        const st = [];
        for (const ch of ['á', 'à', 'â', 'ä', 'ã', 'å', 'ā']) {
            const name = v2.username.replace('qa-', `q${ch}-`);
            for (let i = 0; i < 5; i += 1) st.push(await lg(name, `guess-${ch}-${i}`));
        }
        t('guess-responses', '35 wrong guesses across 7 accent spellings with rotating IPs return the generic 401', { status: st.map((r) => r.status).join(',') }, st.every(invalidCredentials));

        // a successful sign-in on another alias clears the counter
        const v3 = await mkUser('LEARNER', 'clr');
        const pre = [];
        for (let i = 0; i < 4; i += 1) pre.push((await lg(v3.username.replace('qa-', 'qá-'), `w${i}`)).status);
        const ok = await lg(v3.email.toUpperCase(), QA_PW);
        t('success-on-alias', '4 failures on an accent alias, then success by upper-case e-mail', ok, ok.status === 200, `pre ${pre.join(',')}`);
        const post = [];
        for (let i = 0; i < 5; i += 1) post.push(await lg(v3.username, `x${i}`));
        t('counter-cleared', 'five generic failures after successful sign-in', { status: post.map((r) => r.status).join(',') }, post.every(invalidCredentials));
        const sixth = await lg(v3.username, QA_PW);
        t('relocks', 'immediately after those 5, the correct password waits (back-off 1 s)', sixth, invalidCredentials(sixth), `code ${errCode(sixth)} retry-after ${ra(sixth)}`);
        await sleep(1500);
        const after = await lg(v3.username, QA_PW);
        t('unlocks', 'after the 1 s back-off the correct password works', after, after.status === 200);

        // suspended account: same per-account counter, no closed-state leak while locked
        const v4 = await mkUser('LEARNER', 'sus');
        let r = await req(`/api/users?id=${v4.id}`, { method: 'PUT', cookie: a, body: { status: 'suspended' } });
        t('suspend', 'admin suspends the account', r, r.status === 200, `code ${errCode(r)}`);
        r = await lg(v4.username, QA_PW);
        t('suspended-correct', 'suspended account, correct password', r, r.status === 403 && errCode(r) === 'ACCOUNT_CLOSED', `code ${errCode(r)}`);
        r = await lg(v4.username, 'wrong');
        t('suspended-wrong', 'suspended account, wrong password = same answer as unknown', r, r.status === 401 && errCode(r) === 'INVALID_CREDENTIALS', `code ${errCode(r)}`);
        const sv = [];
        for (const u of [v4.username.replace('qa-', 'qá-'), v4.email, v4.username.toUpperCase(), v4.email.toUpperCase()]) sv.push((await lg(u, 'wrong')).status);
        r = await lg(v4.username.replace('qa-', 'qà-'), QA_PW);
        t('suspended-alias-locked', '5 failures across aliases of a suspended account, then correct password by another alias', r, invalidCredentials(r), `failures ${sv.join(',')} -> ${r.status} ${errCode(r)}`);

        // pending account (not active, not in the closed list)
        const v5 = await mkUser('LEARNER', 'pen');
        r = await req(`/api/users?id=${v5.id}`, { method: 'PUT', cookie: a, body: { status: 'pending' } });
        const pend = await lg(v5.username, QA_PW);
        t('pending-account', 'status=pending account, correct password (info)', pend, pend.status !== 200, `status-change ${r.status} ${errCode(r) || ''}; login ${pend.status} ${errCode(pend)}`);

        // enumeration: unknown vs known, status/body/Retry-After sequence and timing
        const known = await mkUser('LEARNER', 'enk');
        const ghost = `qa-r7-${RUN7}-ghost`;
        const seq = async (u) => { const out = []; for (let i = 0; i < 7; i += 1) { const x = await lg(u, `enum-${i}`); out.push({ s: x.status, c: errCode(x), ra: ra(x), b: x.text, ms: x.ms }); } return out; };
        const sk = await seq(known.username);
        const su = await seq(ghost);
        const same = sk.every((x, i) => x.s === su[i].s && x.c === su[i].c && x.b === su[i].b && String(x.ra) === String(su[i].ra));
        t('enum-sequence', 'known vs unknown: 7 wrong attempts give the same status, code, body and Retry-After sequence', { status: sk.map((x) => x.s).join(',') }, same,
            `known ${sk.map((x) => `${x.s}/${x.ra ?? '-'}`).join(' ')} | unknown ${su.map((x) => `${x.s}/${x.ra ?? '-'}`).join(' ')}`);
        // timing: 401 latency, 4 samples per identity, fresh identities
        const kms = []; const ums = [];
        for (let k = 0; k < 3; k += 1) {
            const kk = await mkUser('LEARNER', 'tim');
            for (let i = 0; i < 4; i += 1) kms.push((await lg(kk.username, `t${i}`)).ms);
            for (let i = 0; i < 4; i += 1) ums.push((await lg(`qa-r7-${RUN7}-nobody${k}`, `t${i}`)).ms);
        }
        const mk = median(kms); const mu = median(ums);
        t('enum-timing', 'known vs unknown 401 latency (median of 12 each)', { status: `${mk}ms vs ${mu}ms` }, Math.abs(mk - mu) < 40,
            `known ${kms.join(',')} | unknown ${ums.join(',')} — unknown names skip the password hash`);
    }

    /* ============================================================ L1 logout (API) */
    if (on('L1')) {
        const t = G('L1');
        const me = (c) => req('/api/auth/me', { cookie: c });
        const u = await mkUser('LEARNER', 'lo');
        const fresh = async () => (await (await import('../phase7/lib/core.mjs')).login(u.username, QA_PW)).cookie;
        let c = u.cookie;
        let r = await req('/api/auth/logout', { cookie: c });
        let m = await me(c);
        t('get', 'GET /api/auth/logout with session', r, r.status === 405 && r.headers.get('allow') === 'POST' && m.status === 200, `allow=${r.headers.get('allow')} code ${errCode(r)} me=${m.status}`);
        r = await req('/api/auth/logout', { method: 'HEAD', cookie: c });
        m = await me(c);
        t('head', 'HEAD /api/auth/logout', r, r.status === 405 && r.headers.get('allow') === 'POST' && m.status === 200, `allow=${r.headers.get('allow')} me=${m.status}`);
        r = await req('/api/auth/logout', { cookie: c, headers: { 'x-http-method-override': 'POST', 'x-method-override': 'POST' } });
        m = await me(c);
        t('get-override', 'GET + X-HTTP-Method-Override: POST', r, r.status === 405 && m.status === 200, `me=${m.status}`);
        r = await req('/api/auth/logout/', { cookie: c });
        m = await me(c);
        t('get-slash', 'GET /api/auth/logout/ (trailing slash)', r, r.status !== 200 && m.status === 200, `status ${r.status} loc=${r.headers.get('location')} me=${m.status}`);
        r = await req('/api/auth/logout', { method: 'OPTIONS', cookie: c });
        m = await me(c);
        t('options', 'OPTIONS /api/auth/logout does not log out', r, m.status === 200, `status ${r.status} me=${m.status}`);
        for (const [name, headers] of [
            ['origin-evil', { origin: 'https://evil.example' }],
            ['origin-null', { origin: 'null' }],
            ['origin-suffix', { origin: 'http://localhost:3005.evil.example' }],
            ['origin-https-scheme', { origin: 'https://localhost:3005' }],
            ['origin-127', { origin: 'http://127.0.0.1:3005' }],
            ['sfs-cross-site', { 'sec-fetch-site': 'cross-site' }],
            ['sfs-same-site', { 'sec-fetch-site': 'same-site' }],
            ['sfs-none', { 'sec-fetch-site': 'none' }],
            ['own-origin-but-cross-site', { origin: 'http://localhost:3005', 'sec-fetch-site': 'cross-site' }],
        ]) {
            r = await req('/api/auth/logout', { method: 'POST', cookie: c, headers, body: {} });
            m = await me(c);
            t(`post-${name}`, `POST logout with ${JSON.stringify(headers)}`, r, r.status === 403 && errCode(r) === 'CROSS_SITE_REQUEST' && m.status === 200, `code ${errCode(r)} me=${m.status}`);
        }
        r = await req('/api/auth/logout', { method: 'POST', cookie: c, headers: { origin: 'http://localhost:3005', 'sec-fetch-site': 'same-origin' }, body: {} });
        m = await me(c);
        t('post-same-origin', 'POST logout from the app origin', r, r.status === 200 && m.status === 401, `me after=${m.status}`);
        c = await fresh();
        r = await req('/api/auth/logout', { method: 'POST', cookie: c, body: {} });
        m = await me(c);
        t('post-no-browser-headers', 'POST logout without Origin / Sec-Fetch-Site (non-browser client, info)', r, r.status === 200 && m.status === 401, `me after=${m.status}`);
        r = await req('/api/auth/logout', { method: 'POST', body: {}, headers: { origin: 'http://localhost:3005' } });
        t('post-anon', 'POST logout without a session', r, in_(r.status, [200, 401]), `status ${r.status}`);

        // proxy auth limiter: coded Thai 429 (30 / 10 min per IP and path)
        const ip = randIp();
        let last;
        for (let i = 0; i < 31; i += 1) last = await req('/api/auth/forgot-password', { method: 'POST', ip, body: { email: `qa-r7-${RUN7}-nobody@example.test` } });
        t('proxy-429-forgot', '31st forgot-password from one IP', last, last.status === 429 && errCode(last) === 'RATE_LIMITED' && !!ra(last), `message "${last.data?.error?.message}" retry-after ${ra(last)}`);
        let lastL;
        const ip2 = randIp();
        for (let i = 0; i < 31; i += 1) lastL = await lg(`qa-r7-${RUN7}-spray${i}`, 'x', ip2);
        t('network-429-login', '31st failed login from one IP (different names)', lastL, lastL.status === 429 && errCode(lastL) === 'RATE_LIMITED' && !!ra(lastL), `message "${lastL.data?.error?.message}"`);
    }

    /* ============================================================ F2 media course coverPath allowlist */
    if (on('F2')) {
        const t = G('F2');
        const iA = await mkUser('INSTRUCTOR', 'mcA');
        const iB = await mkUser('INSTRUCTOR', 'mcB');
        const P = '/api/uploads/image?file=';
        const made = [];
        onLate(async (ad) => { for (const id of made) await req(`/api/admin/media/courses/${id}`, { method: 'DELETE', cookie: ad }); });
        const create = async (coverPath, cookie = iA.cookie) => {
            const r = await req('/api/admin/media/courses', { method: 'POST', cookie, body: { title: `${TAG7} mc`, coverPath } });
            const id = r.data?.id ?? r.data?.course?.id;
            if (id) made.push(id);
            return { r, id };
        };
        const bad = [
            '/api/auth/logout', 'https://evil.example/pixel.gif', '//evil.example/api/uploads/image?file=a.png', 'http://localhost:3005/api/uploads/image?file=a.png',
            `${P}a.png&file=b.png`, `${P}a.png&x=1`, '/api/uploads/image?x=1&file=a.png', '/api/uploads/image?file=a.png&file=../../x.png',
            `${P}../a.png`, `${P}..%2Fa.png`, `${P}%2e%2e%2fa.png`, `${P}%252e%252e%252fa.png`, `${P}a%2Fb.png`, `${P}a%5Cb.png`, `${P}a/b.png`, `${P}a\\b.png`,
            `${P}a.png/`, `${P}a.png#x`, `${P}a.png\n`, `${P}a.png\r\n`, `${P}a.png\u0000`, `${P}a.png%00`, `${P}a.png;`, `${P}a.png `, ` ${P}a.png`,
            `${P}a.svg`, `${P}a.PNG`, `${P}a.Png`, `${P}a.JPG`, `${P}a.png.svg`, `${P}a.gif`, `${P}a.html`, `${P}a`, `${P}`, `${P}.png`, `${P}..png`, `${P}a..png`, `${P}...png`,
            `${P}\uff41.png`, `${P}a\u200b.png`, '\uff0fapi/uploads/image?file=a.png', '/api\uff0fuploads/image?file=a.png', '\\api/uploads/image?file=a.png', '/\\api/uploads/image?file=a.png',
            '/API/uploads/image?file=a.png', '/api/uploads/image/?file=a.png', '/api/uploads/image?FILE=a.png', '/api/uploads/image?file%3Da.png', '/api/uploads/image#?file=a.png',
            '/api/uploads/../auth/logout?file=a.png', '/api/uploads/image/../../auth/logout?file=a.png', '/api/uploads/image?file=a.png?x', 'javascript:alert(1)', 'data:image/png;base64,AAAA',
            `${P}${'a'.repeat(473)}.png`, 'a'.repeat(5000), 5, true, ['/api/uploads/image?file=a.png'], { toString: '/api/uploads/image?file=a.png' },
        ];
        const accepted = [];
        for (const v of bad) {
            const { r } = await create(v);
            if (r.status !== 400) accepted.push(`${JSON.stringify(v).slice(0, 80)} -> ${r.status}`);
        }
        t('fuzz-rejected', `${bad.length} malformed coverPath values on POST`, { status: accepted.length ? 'some accepted' : 'all 400' }, accepted.length === 0, accepted.join(' | ') || 'every value -> 400 INVALID_COVER_IMAGE');
        let x = await create('/api/auth/logout');
        t('logout-code', 'coverPath=/api/auth/logout error code', x.r, x.r.status === 400 && errCode(x.r) === 'INVALID_COVER_IMAGE');
        for (const v of [`${P}a.png`, `${P}A-b_c.9.jpg`, `${P}x.jpeg`, `${P}x.webp`, `${P}${'a'.repeat(472)}.png`, `${P}a.svg.png`, `${P}.a.png`, '', null]) {
            x = await create(v);
            const row = x.id ? await one('SELECT cover_path c FROM media_courses WHERE id=?', [x.id]) : null;
            t(`valid-${String(v).slice(-12)}`, `allowed value ${JSON.stringify(v).slice(0, 60)}`, x.r, in_(x.r.status, [200, 201]), `stored=${JSON.stringify(row?.c ?? null).slice(0, 60)} len=${typeof v === 'string' ? v.length : '-'}`);
        }
        // PUT on an existing course
        const { id: mc } = await create(`${P}a.png`);
        const putBad = [];
        for (const v of ['/api/auth/logout', `${P}a.png&file=b.png`, `${P}../a.png`, 'https://evil.example/a.png', `${P}a.PNG`, 7]) {
            const r = await req(`/api/admin/media/courses/${mc}`, { method: 'PUT', cookie: iA.cookie, body: { title: `${TAG7} mc`, coverPath: v } });
            if (r.status !== 400) putBad.push(`${JSON.stringify(v)} -> ${r.status}`);
        }
        const row = await one('SELECT cover_path c FROM media_courses WHERE id=?', [mc]);
        t('put-fuzz', 'PUT malformed coverPath values', { status: putBad.length ? 'accepted' : 'all 400' }, !putBad.length && row.c === `${P}a.png`, `${putBad.join(' | ')} stored=${row.c}`);
        let r = await req(`/api/admin/media/courses/${mc}`, { method: 'PUT', cookie: iA.cookie, body: { title: `${TAG7} mc2` } });
        const row2 = await one('SELECT cover_path c, title FROM media_courses WHERE id=?', [mc]);
        t('put-omit-keeps', 'PUT without coverPath keeps the cover', r, r.status === 200 && row2.c === `${P}a.png`, `stored=${row2.c}`);
        r = await req(`/api/admin/media/courses/${mc}`, { method: 'PUT', cookie: iB.cookie, body: { title: 'x', coverPath: `${P}b.png` } });
        t('put-other-instructor', 'another instructor PUTs the cover (info: media courses are shared to staff?)', r, true, `status ${r.status} ${errCode(r) || ''}`);
        r = await req(`/api/admin/media/courses/${mc}`, { method: 'PUT', cookie: (await mkUser('LEARNER', 'mcl')).cookie, body: { title: 'x', coverPath: `${P}b.png` } });
        t('put-learner', 'learner PUT', r, r.status === 403);
    }

    /* ============================================================ F3 late bind: backfill, cursor, self-heal */
    if (on('F3')) {
        const t = G('F3');
        const iA = await mkUser('INSTRUCTOR', 'f3a');
        const iB = await mkUser('INSTRUCTOR', 'f3b');
        const cA = await mkCourse({ cookie: iA.cookie, instructorIds: [iA.id] });
        const rA = await mkRound(cA.id, { cookie: iA.cookie });
        const s1 = await mkSection(cA.id, { cookie: iA.cookie });
        const s2 = await mkSection(cA.id, { cookie: iA.cookie });
        const pA = await mkPackage(cA.id, { cookie: iA.cookie });
        const pA2 = await mkPackage(cA.id, { cookie: iA.cookie });
        const cB = await mkCourse({ cookie: iB.cookie, instructorIds: [iB.id] });
        const rB = await mkRound(cB.id, { cookie: iB.cookie });
        const sB = await mkSection(cB.id, { cookie: iB.cookie });
        const L = {};
        for (const k of ['done', 'notdone', 'cancel', 'susp', 'pend', 'none', 'otherCourse']) L[k] = await mkUser('LEARNER', `f3${k.slice(0, 3)}`);
        for (const k of ['done', 'notdone', 'cancel', 'susp', 'pend']) await enrol(L[k].cookie, cA.id, rA.id);
        await enrol(L.otherCourse.cookie, cB.id, rB.id);
        for (const k of ['done', 'cancel', 'susp', 'pend']) {
            const r = await ans(L[k].cookie, pA);
            if (!(r.status === 200 && r.data?.completed)) throw new Error(`setup answer ${k} ${r.status} ${errCode(r)}`);
        }
        let r = await ans(L.notdone.cookie, pA, ['ก']);
        t('wrong-answer', 'learner "notdone" answers wrongly (package not completed)', r, r.status === 200 && !r.data?.completed, `completed=${r.data?.completed}`);
        r = await ans(L.otherCourse.cookie, pA);
        t('answer-other-course', 'learner of another course answers package of course A', r, in_(r.status, [403, 404]), `code ${errCode(r)}`);
        const eCancel = await enrId(L.cancel.id, cA.id);
        r = await req(`/api/enrollments/${eCancel.id}/cancel`, { method: 'POST', cookie: a, body: {} });
        const eSusp = await enrId(L.susp.id, cA.id);
        const ePend = await enrId(L.pend.id, cA.id);
        await sql("UPDATE enrollments SET status='suspended' WHERE id=?", [eSusp.id]);
        await sql("UPDATE enrollments SET status='pending' WHERE id=?", [ePend.id]);
        t('setup-states', 'enrolment states: cancel / suspended / pending', { status: r.status }, true, `cancel ${r.status} ${errCode(r) || ''}; now ${(await enrId(L.cancel.id, cA.id)).status}/${(await enrId(L.susp.id, cA.id)).status}/${(await enrId(L.pend.id, cA.id)).status}`);

        // bind s1 -> pA : backfill
        const tb = Date.now();
        r = await put(iA.cookie, { id: s1.id, name: 'late', lessonPackageId: pA.id });
        const bf = r.data?.packageCompletionBackfill;
        t('bind-backfill', 'bind a package that 1 eligible learner already completed', r, r.status === 200 && bf?.projected === 1 && bf?.hasMore === false, `backfill=${JSON.stringify(bf)} ${Date.now() - tb}ms`);
        const eDone = await enrId(L.done.id, cA.id);
        t('done-projected', 'eligible learner: section completed', { status: (await lpRow(eDone.id, s1.id))?.status || 'none' }, (await lpRow(eDone.id, s1.id))?.status === 'completed');
        for (const [k, e] of [['cancel', eCancel], ['susp', eSusp], ['pend', ePend]]) {
            const row = await lpRow(e.id, s1.id);
            t(`not-projected-${k}`, `${k} enrolment is not credited by the backfill`, { status: row?.status || 'none' }, row?.status !== 'completed');
        }
        // self-heal attempts by ineligible learners
        for (const k of ['notdone', 'cancel', 'susp', 'pend', 'none', 'otherCourse']) {
            const b = await beacon(L[k].cookie, s1.id);
            const e = await enrId(L[k].id, cA.id);
            const row = e ? await lpRow(e.id, s1.id) : null;
            t(`beacon-${k}`, `section beacon by learner "${k}"`, b, b.status !== 200 && b.status !== 500 && row?.status !== 'completed', `code ${errCode(b)} row=${row?.status || 'none'}`);
        }
        for (const k of ['cancel', 'susp', 'pend']) {
            const x = await ans(L[k].cookie, pA);
            const e = await enrId(L[k].id, cA.id);
            const row = await lpRow(e.id, s1.id);
            t(`answer-heal-${k}`, `package answer (self-heal path) by "${k}" learner`, x, row?.status !== 'completed' && x.status !== 500, `status ${x.status} ${errCode(x) || ''} row=${row?.status || 'none'}`);
        }
        const bd = await beacon(L.done.cookie, s1.id);
        t('beacon-done', 'beacon by the credited learner', bd, bd.status === 200 && bd.data?.section?.completed === true);

        // cursor: packageCompletionBackfillAfter
        const cur = (cookie, extra) => put(cookie, { id: s1.id, name: 'late', ...extra });
        const badCursors = [0, -1, '0', '-5', 'abc', 1.5, '1.5', '1e3', true, null, {}, [1], '', ' 12', '0x10', 'Infinity', Number.MAX_SAFE_INTEGER + 2, '99999999999999999999999'];
        const cr = [];
        for (const v of badCursors) {
            const x = await cur(iA.cookie, { lessonPackageId: pA.id, packageCompletionBackfillAfter: v });
            cr.push(`${JSON.stringify(v)}->${x.status}${x.status === 200 ? ` ${JSON.stringify(x.data?.packageCompletionBackfill)}` : ''}`);
        }
        t('cursor-invalid', 'invalid cursor values', { status: 'see note' }, cr.every((s) => /->(400)/.test(s) || /->200/.test(s)) && !cr.some((s) => /->500/.test(s)), cr.join(' | '));
        r = await cur(iA.cookie, { lessonPackageId: pA.id, packageCompletionBackfillAfter: 999999999 });
        t('cursor-huge', 'cursor past every enrolment', r, r.status === 200 && r.data?.packageCompletionBackfill?.projected === 0, JSON.stringify(r.data?.packageCompletionBackfill));
        r = await cur(iA.cookie, { packageCompletionBackfillAfter: 1 });
        t('cursor-no-package', 'cursor without lessonPackageId', r, r.status === 400, `code ${errCode(r)}`);
        r = await cur(iA.cookie, { lessonPackageId: String(pA.id), packageCompletionBackfillAfter: 1 });
        t('cursor-package-as-string', 'cursor with lessonPackageId as a string', r, r.status === 400, `code ${errCode(r)}`);
        r = await cur(iA.cookie, { lessonPackageId: pA2.id, packageCompletionBackfillAfter: 1 });
        t('cursor-other-package', 'cursor while switching to another package', r, r.status === 400 && (await one('SELECT lesson_package_id p FROM sections WHERE id=?', [s1.id])).p == pA.id, `code ${errCode(r)}`);
        r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: pA.id, packageCompletionBackfillAfter: 1 });
        t('cursor-first-bind', 'cursor on a first bind (section not yet bound)', r, r.status === 400 && (await one('SELECT lesson_package_id p FROM sections WHERE id=?', [s2.id])).p == null, `code ${errCode(r)}`);
        r = await cur(iB.cookie, { lessonPackageId: pA.id, packageCompletionBackfillAfter: 1 });
        t('cursor-other-instructor', "instructor B on A's section with a cursor", r, r.status === 403, `code ${errCode(r)}`);
        r = await cur(L.done.cookie, { lessonPackageId: pA.id, packageCompletionBackfillAfter: 1 });
        t('cursor-learner', 'learner with a cursor', r, r.status === 403, `code ${errCode(r)}`);
        r = await req('/api/courses/sections', { method: 'PUT', body: { id: s1.id, name: 'x', lessonPackageId: pA.id, packageCompletionBackfillAfter: 1 } });
        t('cursor-anon', 'anonymous with a cursor', r, r.status === 401);
        r = await req('/api/courses/sections', { method: 'PUT', cookie: iB.cookie, body: { id: sB.id, name: 'x', lessonPackageId: pA.id } });
        t('bind-cross-course', "instructor B binds A's package to B's section", r, r.status !== 200, `code ${errCode(r)}`);
        r = await req('/api/courses/sections', { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: `${TAG7} new`, sectionType: 'lesson', status: 'active', lessonPackageId: pA.id, packageCompletionBackfillAfter: 5 } });
        t('post-bind-backfill', 'POST a new section already bound (backfill on create; cursor ignored?)', r, r.status === 200 && r.data?.packageCompletionBackfill?.projected === 1, `backfill=${JSON.stringify(r.data?.packageCompletionBackfill)} code ${errCode(r) || ''}`);

        // re-enrol after cancel: package done in an earlier enrolment (info)
        const re = await enrol(L.cancel.cookie, cA.id, rA.id);
        const eRe = await enrId(L.cancel.id, cA.id);
        const bRe = await beacon(L.cancel.cookie, s1.id);
        t('re-enrol-heal', 'learner re-enrols after cancel: beacon credits the section from the earlier package completion (info)', bRe, true, `enrol ${re.status} ${errCode(re) || ''} new enrolment ${eRe?.id}/${eRe?.status}; beacon ${bRe.status} ${errCode(bRe) || ''}`);
    }

    /* ============================================================ F3 concurrency: one certificate */
    if (on('F3cert')) {
        const t = G('F3-cert');
        const cC = await mkCourse({ extra: { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } });
        const rC = await mkRound(cC.id, { extra: { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } });
        const sC = await mkSection(cC.id);
        const pC = await mkPackage(cC.id);
        let r = await put(a, { id: sC.id, name: 'cert', lessonPackageId: pC.id });
        r = await put(a, { id: sC.id, name: 'cert', status: 'inactive' });
        t('deactivate', 'section bound but inactive', r, r.status === 200);
        const LC = await mkUser('LEARNER', 'cert');
        await enrol(LC.cookie, cC.id, rC.id);
        r = await ans(LC.cookie, pC);
        const e = await enrId(LC.id, cC.id);
        t('complete-while-inactive', 'learner completes the package while the section is inactive', r, r.status === 200 && r.data?.completed === true && !(await lpRow(e.id, sC.id)), `enrol ${e.status}`);
        r = await put(a, { id: sC.id, name: 'cert', status: 'active', lessonPackageId: pC.id, packageCompletionBackfillAfter: Number(e.id) });
        t('reactivate-skip', 'reactivate with a cursor at the learner (skips the backfill for them)', r, r.status === 200 && !(await lpRow(e.id, sC.id)), JSON.stringify(r.data?.packageCompletionBackfill));
        const wave = await Promise.all([
            ...Array.from({ length: 6 }, () => beacon(LC.cookie, sC.id)),
            ...Array.from({ length: 3 }, () => ans(LC.cookie, pC)),
            ...Array.from({ length: 2 }, () => req(`/api/lesson-packages/${pC.id}/progress`, { method: 'POST', cookie: LC.cookie, body: {} })),
        ]);
        const certs = await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [e.id]);
        const lpn = await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [e.id, sC.id]);
        const e2 = await enrId(LC.id, cC.id);
        t('parallel-self-heal', '11 parallel self-heal calls (6 beacons, 3 answers, 2 progress)', { status: wave.map((x) => x.status).join(',') },
            Number(certs.n) === 1 && Number(lpn.n) === 1 && e2.status === 'completed' && !wave.some((x) => x.status >= 500),
            `certificates=${certs.n} progress rows=${lpn.n} enrolment=${e2.status} codes=${wave.map((x) => errCode(x) || x.status).join(',')}`);
        const wave2 = await Promise.all(Array.from({ length: 4 }, () => beacon(LC.cookie, sC.id)));
        const certs2 = await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [e.id]);
        t('second-wave', '4 more parallel beacons after completion', { status: wave2.map((x) => x.status).join(',') }, Number(certs2.n) === 1 && !wave2.some((x) => x.status >= 500), `certificates=${certs2.n}`);
    }

    /* ============================================================ F3 cap: > 100 learners */
    if (!NO_CAP && on('cap')) {
        const t = G('F3-cap');
        const cK = await mkCourse();
        const rK = await mkRound(cK.id);
        const sK = await mkSection(cK.id);
        const pK = await mkPackage(cK.id);
        const N = 105;
        const learners = [];
        const t0 = Date.now();
        for (let i = 0; i < N; i += 5) {
            const batch = await Promise.all(Array.from({ length: Math.min(5, N - i) }, () => mkUser('LEARNER', 'cap')));
            await Promise.all(batch.map((u) => enrol(u.cookie, cK.id, rK.id)));
            const as = await Promise.all(batch.map((u) => ans(u.cookie, pK)));
            if (as.some((x) => !x.data?.completed)) throw new Error(`cap answer ${as.map((x) => x.status).join(',')}`);
            learners.push(...batch);
        }
        const setup = Date.now() - t0;
        let tb = Date.now();
        let r = await put(a, { id: sK.id, name: 'cap', lessonPackageId: pK.id });
        const ms1 = Date.now() - tb;
        const bf1 = r.data?.packageCompletionBackfill;
        t('first-100', `bind with ${N} completed learners`, r, r.status === 200 && bf1?.projected === 100 && bf1?.hasMore === true && !!bf1?.nextAfterId, `${JSON.stringify(bf1)} ${ms1}ms (setup ${Math.round(setup / 1000)}s)`);
        tb = Date.now();
        r = await put(a, { id: sK.id, name: 'cap', lessonPackageId: pK.id, packageCompletionBackfillAfter: bf1?.nextAfterId });
        const bf2 = r.data?.packageCompletionBackfill;
        t('continue', 'continuation PUT with nextAfterId', r, r.status === 200 && bf2?.projected === N - 100 && bf2?.hasMore === false, `${JSON.stringify(bf2)} ${Date.now() - tb}ms`);
        const n = await one("SELECT COUNT(*) n FROM learning_progress WHERE section_id=? AND status='completed'", [sK.id]);
        t('all-projected', `all ${N} learners have the section completed`, { status: n.n }, Number(n.n) === N);
        tb = Date.now();
        r = await put(a, { id: sK.id, name: 'cap', lessonPackageId: pK.id });
        t('rebind-noop', 'rebinding again scans nothing', r, r.status === 200 && r.data?.packageCompletionBackfill?.projected === 0, `${JSON.stringify(r.data?.packageCompletionBackfill)} ${Date.now() - tb}ms`);
    }

    /* ============================================================ L2 sandbox CSP on user-file routes */
    if (on('L2')) {
        const t = G('L2');
        const SANDBOX = "default-src 'none'; sandbox";
        const csp = (r) => r.headers.get('content-security-policy') || '';
        const learner = await mkUser('LEARNER', 'csp');
        const avatar = fs.readdirSync(path.join('public', 'uploads', 'courses')).find((f) => /^avatar-[\w-]+\.png$/.test(f));
        const checks = [];
        // course cover upload (QA file, deleted at the end)
        const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'c.png');
        const cov = await req('/api/admin/courses/cover', { method: 'POST', cookie: a, form: fd });
        if (cov.data?.coverImagePath) trackFile(path.resolve(cov.data.coverImagePath));
        // book with cover
        const book = await mkBook({ cookie: a });
        const bc = await bookUpload(a, book.id, PNG, 'cover', 'image/png');
        // package image
        const pkCourse = await mkCourse();
        const pk = await mkPackage(pkCourse.id, { publish: false });
        const fdi = new FormData(); fdi.append('image', new Blob([PNG], { type: 'image/png' }), 'i.png');
        const pim = await req(`/api/admin/lesson-packages/${pk.id}/images`, { method: 'POST', cookie: a, form: fdi });
        if (pim.data?.imageRef) trackFile(path.resolve(envValue('BOOK_STORAGE_DIR') || envValue('MEDIA_STORAGE_DIR') || 'storage/books', pim.data.imageRef));
        const tpl = await one('SELECT id FROM certificate_templates ORDER BY id LIMIT 1');
        checks.push(['uploads image', `/api/uploads/image?file=${avatar}`, learner.cookie]);
        checks.push(['uploads image 404', '/api/uploads/image?file=nope-qa.png', learner.cookie]);
        checks.push(['static /uploads', `/uploads/courses/${avatar}`, null]);
        checks.push(['course cover', cov.data?.coverUrl || '/api/course-covers/1/missing.png', a]);
        checks.push(['book cover', `/api/books/${book.id}/cover`, a]);
        checks.push(['book file', `/api/books/${book.id}/file`, a, { range: 'bytes=0-20' }]);
        checks.push(['package image', `/api/lesson-packages/${pk.id}/images/${pim.data?.imageRef || 'x.png'}`, a]);
        checks.push(['media stream', '/api/media/stream/41', a, { range: 'bytes=0-20' }]);
        checks.push(['certificate template background', `/api/admin/certificate-templates/${tpl?.id || 1}/images/background`, a]);
        checks.push(['certificate template signature', `/api/admin/certificate-templates/${tpl?.id || 1}/images/signature`, a]);
        for (const [name, p, cookie, headers = {}] of checks) {
            const r = await req(p, { cookie, headers });
            t(`file-${name.replace(/\s+/g, '-')}`, `GET ${name}`, r, csp(r) === SANDBOX, `status ${r.status} ct=${r.headers.get('content-type')} nosniff=${r.headers.get('x-content-type-options')} csp="${csp(r)}"`);
        }
        t('setup', 'fixtures for file routes', { status: `${cov.status}/${bc.status}/${pim.status}` }, true, `cover upload ${cov.status}, book cover ${bc.status}, package image ${pim.status} ${errCode(pim) || ''}`);
        for (const [p, cookie] of [['/', null], ['/courses', null], ['/login', null], ['/about', null], ['/dashboard', learner.cookie], ['/admin-dashboard/media', a], ['/admin-dashboard/media/courses', a], ['/courses/46', null], ['/api/health', null], ['/books', learner.cookie]]) {
            const r = await req(p, { cookie });
            const c = csp(r);
            t(`page-${p.replace(/\W+/g, '-') || 'root'}`, `app CSP still on ${p}`, r, /default-src 'self'/.test(c) && !/sandbox/.test(c), `status ${r.status} csp="${c.slice(0, 60)}…"`);
        }
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r2');
if (failed) process.exitCode = 1;

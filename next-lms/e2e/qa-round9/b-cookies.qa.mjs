/*
 * QA round 9 / B: Set-Cookie hygiene for login / logout / touch / register /
 * google callback, plus logout -> login -> touch with a small browser-like jar.
 */
import { req, rec, saveResults, mkUser, PW, RUN, ex } from './lib.mjs';

const code = (r) => r.data?.error?.code;
const cookiesOf = (r) => r.setCookie || [];
const named = (r, n) => cookiesOf(r).filter((c) => c.startsWith(`${n}=`));
const dupScopes = (r) => {
    const keys = cookiesOf(r).map((c) => `${c.split('=')[0]}|${(/;\s*Domain=([^;]+)/i.exec(c) || [])[1] || 'host'}`);
    return keys.filter((k, i) => keys.indexOf(k) !== i);
};
const sane = (r) => cookiesOf(r).every((c) => /;\s*Path=\//i.test(c) && /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c));

/** Minimal browser-like jar (host-only, honours Max-Age=0 / past Expires). */
class Jar {
    constructor() { this.m = new Map(); }
    take(r) {
        for (const c of cookiesOf(r)) {
            if (/;\s*Domain=/i.test(c)) continue;
            const [pair] = c.split(';'); const i = pair.indexOf('=');
            const name = pair.slice(0, i); const value = pair.slice(i + 1);
            const gone = /Max-Age=0\b/i.test(c) || /Expires=Thu, 01 Jan 1970/i.test(c) || value === '';
            if (gone) this.m.delete(name); else this.m.set(name, value);
        }
    }
    get header() { return [...this.m].map(([k, v]) => `${k}=${v}`).join('; '); }
}

const u = await mkUser('ck');
const jar = new Jar();
let r = await req('/api/auth/login', { method: 'POST', body: { username: u.username, password: PW } });
jar.take(r);
rec('B-01', 'login Set-Cookie: one lms_session, marker cleared once, no duplicate scope, sane flags', named(r, 'lms_session').length, r.status === 200 && named(r, 'lms_session').length === 1 && named(r, 'lms_logged_out').length === 1 && !dupScopes(r).length && sane(r), cookiesOf(r).map((c) => c.replace(/=[^;]{8,}/, '=<v>')).join(' || '));
const oldCookie = `lms_session=${jar.m.get('lms_session')}`;
r = await req('/api/auth/me', { cookie: jar.header });
rec('B-02', 'session works after login', r, r.status === 200, '');
r = await req('/api/auth/touch', { method: 'POST', cookie: jar.header });
jar.take(r);
rec('B-03', 'touch while signed in: 200, one lms_session', r, r.status === 200 && named(r, 'lms_session').length === 1 && !dupScopes(r).length && sane(r), cookiesOf(r).map((c) => c.replace(/=[^;]{8,}/, '=<v>')).join(' || '));
r = await req('/api/auth/logout', { method: 'POST', cookie: jar.header });
jar.take(r);
rec('B-04', 'logout: 200, session cleared once, marker set once', r, r.status === 200 && named(r, 'lms_session').length === 1 && named(r, 'lms_logged_out').length === 1 && !dupScopes(r).length && jar.m.get('lms_logged_out') === '1' && !jar.m.has('lms_session'), cookiesOf(r).join(' || '));
r = await req('/api/auth/touch', { method: 'POST', cookie: jar.header });
rec('B-05', 'touch after logout (jar)', r, r.status === 401, ex(r, 80));
r = await req('/api/auth/touch', { method: 'POST', cookie: oldCookie });
rec('B-06', 'touch with the old (revoked) cookie and no marker', r, r.status === 401, ex(r, 80));
r = await req('/api/auth/me', { cookie: oldCookie });
rec('B-07', 'old cookie on /api/auth/me', r, r.status === 401, ex(r, 80));
r = await req('/api/auth/login', { method: 'POST', cookie: jar.header, body: { username: u.username, password: PW } });
jar.take(r);
rec('B-08', 'login again (password) after logout: marker removed from jar', r, r.status === 200 && !jar.m.has('lms_logged_out') && jar.m.has('lms_session'), `jar=${[...jar.m.keys()].join(',')}`);
r = await req('/api/auth/me', { cookie: jar.header });
rec('B-09', 'session works after re-login', r, r.status === 200, '');
r = await req('/api/auth/touch', { method: 'POST', cookie: jar.header });
rec('B-10', 'touch after re-login', r, r.status === 200, '');
// Stale marker still in a jar together with a fresh session (browser that missed the clear).
r = await req('/api/auth/touch', { method: 'POST', cookie: `${jar.header}; lms_logged_out=1` });
rec('B-11', 'touch with fresh session + stale marker', r, r.status === 401 && named(r, 'lms_session').length <= 1 && !dupScopes(r).length, `${r.status} ${cookiesOf(r).length} cookies`);
r = await req('/api/auth/logout', { method: 'POST', cookie: jar.header, headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
rec('B-12', 'cross-site logout refused without cookie headers', r, r.status === 403 && code(r) === 'CROSS_SITE_REQUEST' && cookiesOf(r).length === 0, ex(r, 100));
r = await req('/api/auth/logout', { method: 'GET', cookie: jar.header });
rec('B-13', 'GET logout', r, r.status === 405 && cookiesOf(r).length === 0, ex(r, 80));
r = await req('/api/auth/me', { cookie: jar.header });
rec('B-14', 'session still valid after refused logouts', r, r.status === 200, '');

/* Prod-like host: domain scopes */
const host = { host: 'learn.goskillup-qa.example' };
r = await req('/api/auth/login', { method: 'POST', headers: host, body: { username: u.username, password: PW } });
const domains = cookiesOf(r).map((c) => (/;\s*Domain=([^;]+)/i.exec(c) || [])[1] || 'host');
rec('B-15', 'login on a prod-like host: one cookie per scope', `${r.status}`, r.status === 200 && named(r, 'lms_session').length === 1 && !dupScopes(r).length, `scopes=${cookiesOf(r).map((c) => `${c.split('=')[0]}@${(/;\s*Domain=([^;]+)/i.exec(c) || [])[1] || 'host'}`).join(',')}`);
void domains;
const hostJar = new Jar(); hostJar.take(r);
r = await req('/api/auth/logout', { method: 'POST', headers: host, cookie: hostJar.header });
rec('B-16', 'logout on a prod-like host: session cleared in every scope once', r, r.status === 200 && !dupScopes(r).length && named(r, 'lms_session').length >= 3 && named(r, 'lms_logged_out').length === named(r, 'lms_session').length, `scopes=${cookiesOf(r).map((c) => `${c.split('=')[0]}@${(/;\s*Domain=([^;]+)/i.exec(c) || [])[1] || 'host'}`).join(',')}`);
r = await req('/api/auth/logout', { method: 'POST', headers: { host: 'a..b.example' } });
rec('B-17', 'malformed host: no Domain= cookies', r, r.status === 200 && cookiesOf(r).every((c) => !/Domain=/i.test(c)), cookiesOf(r).length + ' cookies');
r = await req('/api/auth/logout', { method: 'POST', headers: { host: 'evil.example;x=y' } });
rec('B-18', 'host with ";": no injected attributes', r, r.status === 200 && cookiesOf(r).every((c) => !/x=y/.test(c)), `${r.status} ${cookiesOf(r).length} cookies`);

/* register + google callback headers */
r = await req('/api/auth/register', { method: 'POST', body: { email: `qa-r9-${RUN}-reg@example.test`, password: PW, confirmPassword: PW, fullName: 'คิวเอ ลงทะเบียน', acceptTerms: true, consent: true } });
rec('B-19', 'register: session cleared once, no duplicate scope', r, [200, 201, 400, 429].includes(r.status) && named(r, 'lms_session').length <= 1 && !dupScopes(r).length, `${r.status} ${code(r) || ''} cookies=${cookiesOf(r).map((c) => c.split(';')[0].replace(/=.*/, '')).join(',')}`);
r = await req('/api/auth/google/callback?code=x&state=y');
rec('B-20', 'google callback with bad state: redirect, sane cookies, no session', r, [302, 303, 307].includes(r.status) && named(r, 'lms_session').filter((c) => !/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) && !/^lms_session=;/.test(c)).length === 0 && !dupScopes(r).length, `${r.status} loc=${(r.headers.get('location') || '').replace(/^https?:\/\/[^/]+/, '')} cookies=${cookiesOf(r).map((c) => c.split(';')[0].replace(/=.+/, '=<v>')).join(',')}`);
saveResults('b-cookies');

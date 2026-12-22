/** @jest-environment node */
/*
 * QA round 2: open-redirect corpus for every `next` validator (Google start/callback server
 * helper, auth screens, /auth/callback target). Pure unit, no DB, no server.
 * Run: npx jest --runInBand --testMatch "**\/e2e/qa-round2/next-redirect.qa.js"
 */
import { safeNextPath as serverSafe } from '@/lib/server/safe-next-path';
import { postAuthNext } from '@/components/auth/safeNext';
import { callbackTarget } from '@/app/auth/callback/target';

const BAD = [
    '//evil.com', '/\\evil.com', '/%2F%2Fevil.com', '/%2f/evil.com', '/%5Cevil.com', '/%5C%5Cevil.com', 'https://evil.com',
    'javascript:alert(1)', ' //evil.com', '/\t/evil.com', '/%09/evil.com', '/%0d%0a//evil.com', '\\\\evil.com', 'evil.com',
    '/%E0%A4%A', `/${'a'.repeat(600)}`, '/\u0000x',
];
const resolvesOffsite = (p) => {
    if (!p) return false;
    try { return new URL(p, 'https://app.example').origin !== 'https://app.example'; } catch { return true; }
};

test('every next validator keeps the user on-site', () => {
    const failures = [];
    for (const raw of BAD) {
        const outs = { server: serverSafe(raw, ''), auth: postAuthNext(raw), callback: callbackTarget(raw, 'learner') };
        for (const [k, v] of Object.entries(outs)) {
            const ok = !resolvesOffsite(v);
            console.log(`${ok ? 'PASS' : 'FAIL'} ${k} ${JSON.stringify(raw).slice(0, 40)} -> ${JSON.stringify(v).slice(0, 60)}`);
            if (!ok) failures.push(`${k}:${raw}`);
        }
    }
    expect(postAuthNext('/login?next=/x')).toBeNull();
    expect(callbackTarget('/register', 'admin')).toBe('/admin-dashboard');
    expect(callbackTarget('/courses/53', 'learner')).toBe('/courses/53');
    expect(failures).toEqual([]);
});

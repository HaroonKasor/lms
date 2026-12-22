/** @jest-environment node */
import fs from 'fs';
import path from 'path';
import { callbackNext, callbackTarget } from './target';

describe('Google sign-in callback target', () => {
    it.each([
        ['/\\evil.com'],
        ['//evil.com'],
        ['/%2F%2Fevil.com'],
        ['/%5Cevil.com'],
        ['https://evil.com/x'],
        ['javascript:alert(1)'],
        ['/login?next=/dashboard'],
        [''],
        [null],
    ])('rejects %p and falls back to the role home', (next) => {
        expect(callbackTarget(next, 'learner')).toBe('/dashboard');
        expect(callbackTarget(next, 'ADMIN')).toBe('/admin-dashboard');
        expect(callbackTarget(next, 'instructor')).toBe('/admin-dashboard');
        expect(callbackNext(next)).toBe('');
    });

    it('keeps a same-site path', () => {
        expect(callbackTarget('/paths/7?tab=1', 'learner')).toBe('/paths/7?tab=1');
        expect(callbackNext('/courses/12?enroll=1')).toBe('/courses/12?enroll=1');
    });

    it('the page uses this helper, not its own check', () => {
        const source = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8');
        expect(source).toMatch(/from '\.\/target'/);
        expect(source).not.toMatch(/function normalizeNextPath/);
    });
});

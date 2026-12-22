/** @jest-environment node */
import { isProtectedPath } from './IdleSessionGuard';

// Public pages must never start the touch -> forceLogout loop for anonymous
// visitors; the guard follows src/proxy.js (USER_PROTECTED_PREFIXES, the admin
// prefix and the course learning screens).
describe('isProtectedPath', () => {
    it.each([
        '/', '/courses', '/courses/12', '/courses/abc', '/courses/12/reviews', '/courses/12/learning',
        '/search', '/help', '/help/account', '/paths', '/paths/3', '/instructors/4', '/assessment', '/assessment/office-skills',
        '/verify', '/verify/ABC', '/contact', '/about', '/privacy', '/terms', '/register', '/login', '/verify-email', '/welcome', '/maintenance',
        '/dashboards', '/profiles', '',
    ])('%s is public', (path) => {
        expect(isProtectedPath(path)).toBe(false);
    });

    it.each([
        '/dashboard', '/my-learning', '/my-courses', '/my-courses/2', '/my-notes', '/training-results', '/profile', '/profile/security',
        '/learner-dashboard', '/admin-dashboard', '/admin-dashboard/learn/course',
        '/courses/12/learn', '/courses/12/play', '/courses/12/quiz', '/courses/12/report', '/courses/12/learn/3',
    ])('%s needs a session', (path) => {
        expect(isProtectedPath(path)).toBe(true);
    });
});

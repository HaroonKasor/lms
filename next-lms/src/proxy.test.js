/** @jest-environment node */

jest.mock('./lib/session', () => ({
  LOGOUT_MARKER_COOKIE_NAME: 'logout_marker',
  SESSION_COOKIE_NAME: 'session',
  verifySessionToken: jest.fn(async (token) => {
    if (token === 'learner') return { uid: 1, role: 'learner' };
    if (token === 'instructor') return { uid: 2, role: 'instructor' };
    if (token === 'admin') return { uid: 3, role: 'admin' };
    if (token === 'must-change') return { uid: 4, role: 'learner', mcp: 1 };
    return null;
  }),
}));

import { NextRequest } from 'next/server';
import { config, normalizeTinCanPath, proxy } from './proxy';
import { getTrustedRequestIp } from './lib/request-ip';
import { clearRateLimitKey } from './lib/server/rate-limit';

function request(path, { method = 'GET', role = null, headers = {} } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(role ? { cookie: `session=${role}` } : {}), ...headers },
  });
}

describe('proxy auth rate limiting', () => {
  test.each([
    ['/api/auth/login', 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่', 300],
    ['/api/auth/register', 'มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง'],
    ['/api/auth/forgot-password', 'มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง'],
    ['/api/auth/reset-password', 'มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง'],
  ])(
    'returns a coded Thai 429 with Retry-After for %s', async (path, message, maxAttempts = 30) => {
      const req = request(path, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.30' } });
      const key = `api:${path}:${getTrustedRequestIp(req)}`;
      clearRateLimitKey(key);
      try {
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          expect((await proxy(req)).status).toBe(200);
        }
        const response = await proxy(req);
        expect(response.status).toBe(429);
        expect(response.headers.get('Retry-After')).toMatch(/^\d+$/);
        expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect(Number(response.headers.get('Retry-After'))).toBeLessThanOrEqual(600);
        await expect(response.json()).resolves.toEqual({
          error: { code: 'RATE_LIMITED', message },
        });
      } finally {
        clearRateLimitKey(key);
      }
    },
  );
});

describe('TinCan proxy gate', () => {
  const originalEnabled = process.env.TINCAN_ENABLED;
  const originalOrigin = process.env.TINCAN_CONTENT_ORIGIN;

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.TINCAN_ENABLED;
    else process.env.TINCAN_ENABLED = originalEnabled;
    if (originalOrigin === undefined) delete process.env.TINCAN_CONTENT_ORIGIN;
    else process.env.TINCAN_CONTENT_ORIGIN = originalOrigin;
  });

  test.each(['/%63ontent/x', '/content%2Fx', '/CONTENT/x', '//content/x'])(
    'blocks %s while disabled', async (pathname) => {
      delete process.env.TINCAN_ENABLED;
      delete process.env.TINCAN_CONTENT_ORIGIN;
      expect((await proxy({ nextUrl: { pathname } })).status).toBe(404);
    },
  );

  test.each(['/api/xapi/statements', '/API/xapi/statements', '/api/%78api/statements'])(
    'QA round 2 F24: blocks %s while disabled', async (pathname) => {
      delete process.env.TINCAN_ENABLED;
      delete process.env.TINCAN_CONTENT_ORIGIN;
      expect((await proxy({ nextUrl: { pathname }, method: 'POST' })).status).toBe(404);
    },
  );

  test('normalizes repeated encoding, backslashes, slash runs, and case', () => {
    expect(normalizeTinCanPath('/%2563ONTENT\\x//')).toBe('/content/x');
  });
});

describe('proxy public access matrix', () => {
  test('must-change-password sessions are limited to the password API, touch, and logout', async () => {
    expect((await proxy(request('/api/me', { role: 'must-change' }))).status).toBe(403);
    await expect((await proxy(request('/api/me', { role: 'must-change' }))).json()).resolves.toEqual({ error: { code: 'MUST_CHANGE_PASSWORD', message: expect.any(String) } });
    expect((await proxy(request('/api/me/password', { role: 'must-change', method: 'POST' }))).status).toBe(200);
    expect((await proxy(request('/api/auth/logout', { role: 'must-change', method: 'POST' }))).status).toBe(200);
    expect((await proxy(request('/api/auth/touch', { role: 'must-change', method: 'POST' }))).status).toBe(200);
    const page = await proxy(request('/dashboard', { role: 'must-change' }));
    const location = new URL(page.headers.get('location'));
    expect(location.pathname).toBe('/profile/change-password');
    expect(location.searchParams.get('next')).toBe('/dashboard');
    const queryPage = await proxy(request('/my-courses?tab=pending', { role: 'must-change' }));
    expect(new URL(queryPage.headers.get('location')).searchParams.get('next')).toBe('/my-courses?tab=pending');
  });
  test('redirects a valid legacy verification query before rendering', async () => {
    const response = await proxy(request('/verify?code=cert_1234567890123456'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost/verify/cert_1234567890123456');
  });

  test.each(['short', 'bad/value', 'x'.repeat(129)])('does not redirect invalid verification code %s', async (code) => {
    expect((await proxy(request(`/verify?code=${encodeURIComponent(code)}`))).status).toBe(200);
  });
  const phaseOnePages = [
    '/search', '/help', '/help/account', '/contact', '/about', '/privacy', '/terms',
    '/paths', '/paths/12', '/instructors/12', '/assessment/skills', '/verify/cert_x',
    '/register', '/verify-email', '/welcome', '/maintenance',
  ];

  test.each(phaseOnePages)('keeps Phase 1 page public for every role and trailing slash: %s', async (path) => {
    for (const role of [null, 'learner', 'instructor', 'admin']) {
      const expected = path === '/register' && role ? 307 : 200;
      expect((await proxy(request(path, { role }))).status).toBe(expected);
      expect((await proxy(request(`${path}/`, { role, method: 'HEAD' }))).status).toBe(expected);
    }
  });

  test.each([
    ['/api/catalog/courses', 'GET'], ['/api/catalog/courses/', 'HEAD'], ['/api/search?q=ab', 'GET'],
    ['/api/help/categories', 'GET'], ['/api/help/categories/account/', 'HEAD'], ['/api/help/articles/register', 'GET'],
    ['/api/help/search?q=ab', 'GET'], ['/api/help/popular', 'HEAD'], ['/api/contact/topics', 'GET'],
    ['/api/course-finder', 'POST'], ['/api/auth/verify-email?token=x', 'GET'], ['/api/auth/resend-verification', 'POST'],
  ])('allows anonymous Phase 1 public API %s %s', async (path, method) => {
    expect((await proxy(request(path, { method }))).status).toBe(200);
  });

  test.each(['learner', 'instructor'])('blocks %s from contact-message admin API', async (role) => {
    expect((await proxy(request('/api/admin/contact-messages', { role }))).status).toBe(403);
  });

  test('permits admin contact-message admin API', async () => {
    expect((await proxy(request('/api/admin/contact-messages', { role: 'admin' }))).status).toBe(200);
  });

  test.each([
    '/api/courses/12', '/api/paths', '/api/paths/12', '/api/instructors/12',
    '/api/assessments/skills',
    '/api/certificates/verify/cert_1234567890123456789012345678901234567890123',
    '/api/course-reviews?courseId=12', '/api/media/stream/12', '/api/cron/transcripts',
  ])('allows anonymous GET %s', async (path) => {
    expect((await proxy(request(path))).status).toBe(200);
  });

  test.each(['GET', 'HEAD'])('allows anonymous %s on the public reviews endpoint', async (method) => {
    const response = await proxy(request('/api/course-reviews/public', { method }));
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  test.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('requires a session for %s on public reviews', async (method) => {
    expect((await proxy(request('/api/course-reviews/public', { method }))).status).toBe(401);
  });

  test.each(['GET', 'HEAD'])('requires a session for %s on a public reviews subpath', async (method) => {
    expect((await proxy(request('/api/course-reviews/public/x', { method }))).status).toBe(401);
  });

  test('normalizes a trailing slash for public matching', async () => {
    expect((await proxy(request('/api/paths/'))).status).toBe(200);
  });

  test('does not let HEAD, method override, or POST bypass GET-only public routes', async () => {
    expect((await proxy(request('/api/courses/12', { method: 'HEAD' }))).status).toBe(401);
    expect((await proxy(request('/api/courses/12', { method: 'POST', headers: { 'x-http-method-override': 'GET' } }))).status).toBe(401);
    expect((await proxy(request('/api/paths', { method: 'POST' }))).status).toBe(401);
  });

  test('allows only POST for anonymous assessment scoring', async () => {
    expect((await proxy(request('/api/assessments/skills/score', { method: 'POST' }))).status).toBe(200);
    expect((await proxy(request('/api/assessments/skills/score'))).status).toBe(401);
  });

  test('keeps course learning routes protected while catalogue pages are public', async () => {
    expect((await proxy(request('/courses'))).status).toBe(200);
    expect((await proxy(request('/courses/12'))).status).toBe(200);
    expect((await proxy(request('/courses/12/learn'))).status).toBe(307);
    expect((await proxy(request('/courses/12/play'))).status).toBe(307);
    expect((await proxy(request('/courses/12/quiz'))).status).toBe(307);
    expect((await proxy(request('/courses/12/report'))).status).toBe(307);
  });

  test('matches every page while excluding Next internals and static assets', () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    for (const pathname of ['/', '/about', '/contact', '/courses', '/new-top-level-page']) {
      expect(pattern.test(pathname)).toBe(true);
    }
    for (const pathname of ['/_next/static/chunks/app.js', '/_next/image?url=%2Fcourse.png', '/favicon.ico', '/images/course.png', '/robots.txt']) {
      expect(pattern.test(pathname)).toBe(false);
    }
  });

  test('allows learner but restricts its admin API access', async () => {
    expect((await proxy(request('/api/me', { role: 'learner' }))).status).toBe(200);
    expect((await proxy(request('/api/admin/courses', { role: 'learner' }))).status).toBe(403);
  });

  test('permits instructor only through course and media admin proxy lanes', async () => {
    expect((await proxy(request('/api/admin/courses/12', { role: 'instructor' }))).status).toBe(200);
    expect((await proxy(request('/api/admin/media/items/12', { role: 'instructor' }))).status).toBe(200);
    expect((await proxy(request('/api/admin/users', { role: 'instructor' }))).status).toBe(403);
  });

  test.each([
    [null, 401], ['learner', 403], ['instructor', 200], ['admin', 200],
  ])('questionnaire admin access matrix for %s', async (role, status) => {
    expect((await proxy(request('/api/admin/questionnaires/', { role }))).status).toBe(status);
    expect((await proxy(request('/api/admin/questionnaires/12', { role, method: 'HEAD' }))).status).toBe(status);
  });

  test('permits admin API requests', async () => {
    expect((await proxy(request('/api/admin/users', { role: 'admin' }))).status).toBe(200);
  });
});

describe('maintenance mode', () => {
  const originalMode = process.env.MAINTENANCE_MODE;
  const originalUntil = process.env.MAINTENANCE_UNTIL;

  afterEach(() => {
    if (originalMode === undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE = originalMode;
    if (originalUntil === undefined) delete process.env.MAINTENANCE_UNTIL;
    else process.env.MAINTENANCE_UNTIL = originalUntil;
  });

  test('is off by default', async () => {
    delete process.env.MAINTENANCE_MODE;
    expect((await proxy(request('/api/me'))).status).toBe(401);
  });

  test('returns a coded 503 from APIs', async () => {
    process.env.MAINTENANCE_MODE = '1';
    const response = await proxy(request('/api/me'));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBeTruthy();
    await expect(response.json()).resolves.toEqual({
      error: { code: 'MAINTENANCE', message: 'The service is temporarily unavailable for maintenance.' },
    });
  });

  test('rewrites pages with 503 and lets admin, login, and health through', async () => {
    process.env.MAINTENANCE_MODE = '1';
    const page = await proxy(request('/courses/12'));
    expect(page.status).toBe(503);
    expect(page.headers.get('x-middleware-rewrite')).toContain('/maintenance');
    expect((await proxy(request('/api/me', { role: 'admin' }))).status).toBe(200);
    expect((await proxy(request('/login'))).status).toBe(200);
    expect((await proxy(request('/api/health'))).status).toBe(200);
  });

  test.each(['/', '/about', '/contact', '/courses', '/courses/12'])('rewrites anonymous %s', async (pathname) => {
    process.env.MAINTENANCE_MODE = '1';
    const page = await proxy(request(pathname));
    expect(page.status).toBe(503);
    expect(page.headers.get('x-middleware-rewrite')).toContain('/maintenance');
  });

  test.each(['/_next/static/chunks/app.js', '/_next/image?url=%2Fcourse.png', '/favicon.ico', '/images/course.png'])(
    'leaves static asset %s outside proxy handling',
    (pathname) => {
      const pattern = new RegExp(`^${config.matcher[0]}$`);
      expect(pattern.test(pathname)).toBe(false);
    },
  );
});

describe('loginRedirect keeps the original query only inside next', () => {
  test.each([
    ['/my-courses?tab=pending', '/my-courses?tab=pending'],
    ['/courses/12/play?clip=3&t=40', '/courses/12/play?clip=3&t=40'],
    ['/admin-dashboard/media?next=https://evil.example', '/admin-dashboard/media?next=https://evil.example'],
    ['/dashboard', '/dashboard'],
  ])('%s → /login?next=…', async (path, next) => {
    const response = await proxy(request(path));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get('location'));
    expect(location.pathname).toBe('/login');
    expect([...location.searchParams.keys()]).toEqual(['next']);
    expect(location.searchParams.get('next')).toBe(next);
  });
});

describe('question bank proxy access matrix', () => {
  const paths = ['/api/admin/question-bank/banks', '/api/admin/question-bank/banks/5/questions/', '/api/admin/question-bank/quizzes/4/rules'];
  test.each(paths)('%s: anonymous 401, learner 403, instructor and admin pass (GET/HEAD/PUT)', async (path) => {
    for (const method of ['GET', 'HEAD', 'PUT']) {
      expect((await proxy(request(path, { method }))).status).toBe(401);
      expect((await proxy(request(path, { method, role: 'learner' }))).status).toBe(403);
      expect((await proxy(request(path, { method, role: 'instructor' }))).status).toBe(200);
      expect((await proxy(request(path, { method, role: 'admin' }))).status).toBe(200);
    }
  });

  const phase6 = ['/api/admin/books', '/api/admin/books/', '/api/admin/books/7', '/api/admin/books/7/', '/api/admin/lesson-packages', '/api/admin/lesson-packages/', '/api/admin/lesson-packages/3'];
  test.each(phase6)('4b item 12: %s: anonymous 401, learner 403, instructor and admin pass (GET/HEAD/POST/PATCH/DELETE)', async (path) => {
    for (const method of ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']) {
      expect((await proxy(request(path, { method }))).status).toBe(401);
      expect((await proxy(request(path, { method, role: 'learner' }))).status).toBe(403);
      expect((await proxy(request(path, { method, role: 'instructor' }))).status).toBe(200);
      expect((await proxy(request(path, { method, role: 'admin' }))).status).toBe(200);
    }
  });

  test('4b item 11: the certificate template list is reachable by instructors (the route keeps writes admin-only)', async () => {
    expect((await proxy(request('/api/admin/certificate-templates', { role: 'instructor' }))).status).toBe(200);
    expect((await proxy(request('/api/admin/certificate-templates/4', { role: 'instructor', method: 'PATCH' }))).status).toBe(403);
    expect((await proxy(request('/api/admin/certificate-templates', { role: 'learner' }))).status).toBe(403);
  });

  const phase5 = ['/api/admin/reports', '/api/admin/reports/', '/api/admin/reports/learners', '/api/admin/reports/learners/export/', '/api/admin/dashboard', '/api/admin/dashboard/'];
  test.each(phase5)('Phase 5: %s: anonymous 401, learner 403, instructor and admin pass (GET/HEAD/POST)', async (path) => {
    for (const method of ['GET', 'HEAD', 'POST']) {
      expect((await proxy(request(path, { method }))).status).toBe(401);
      expect((await proxy(request(path, { method, role: 'learner' }))).status).toBe(403);
      expect((await proxy(request(path, { method, role: 'instructor' }))).status).toBe(200);
      expect((await proxy(request(path, { method, role: 'admin' }))).status).toBe(200);
    }
  });

  test.each(['/api/admin/health', '/api/admin/health/', '/api/admin/health/db', '/api/admin/reportsx', '/api/admin/dashboard-export'])('Phase 5: %s is admin-only (GET/HEAD)', async (path) => {
    for (const method of ['GET', 'HEAD']) {
      expect((await proxy(request(path, { method }))).status).toBe(401);
      expect((await proxy(request(path, { method, role: 'learner' }))).status).toBe(403);
      expect((await proxy(request(path, { method, role: 'instructor' }))).status).toBe(403);
      expect((await proxy(request(path, { method, role: 'admin' }))).status).toBe(200);
    }
  });

  test.each(['/api/admin/booksx', '/api/admin/lesson-packages-export', '/api/admin/users'])('4b item 12: %s stays admin-only', async (path) => {
    expect((await proxy(request(path, { role: 'instructor' }))).status).toBe(403);
    expect((await proxy(request(path, { role: 'admin' }))).status).toBe(200);
  });

  test('learner attempt routes need a session', async () => {
    for (const path of ['/api/quizzes/4/attempts', '/api/quizzes/attempts/9/submit']) {
      expect((await proxy(request(path, { method: 'POST' }))).status).toBe(401);
      expect((await proxy(request(path, { method: 'POST', role: 'learner' }))).status).toBe(200);
    }
  });

  test('the question-bank admin page is open to instructors, not learners', async () => {
    expect((await proxy(request('/admin-dashboard/question-bank', { role: 'instructor' }))).status).toBe(200);
    expect((await proxy(request('/admin-dashboard/question-bank', { role: 'learner' }))).status).toBe(307);
  });
});

describe('course questionnaire and completion pages are protected', () => {
  test.each(['/courses/53/questionnaire', '/courses/53/complete', '/courses/53/complete/', '/courses/53/questionnaire?x=1'])('%s', async (path) => {
    for (const method of ['GET', 'HEAD']) {
      const anonymous = await proxy(request(path, { method }));
      expect(anonymous.status).toBe(307);
      const location = new URL(anonymous.headers.get('location'), 'http://localhost');
      // A trailing slash keeps Next's trailing-slash form (/login/), which Next normalises.
      expect(location.pathname.replace(/\/$/, '')).toBe('/login');
      expect(location.searchParams.get('next')).toMatch(/^\/courses\/53\/(questionnaire|complete)/);
      for (const role of ['learner', 'instructor', 'admin']) {
        expect((await proxy(request(path, { method, role }))).status).toBe(200);
      }
    }
  });

  test('the public course page itself stays public', async () => {
    expect((await proxy(request('/courses/53'))).status).toBe(200);
  });
});

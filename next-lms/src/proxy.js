import { NextResponse } from 'next/server';
import {
    LOGOUT_MARKER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    verifySessionToken,
} from './lib/session';
import { takeRateLimitToken } from './lib/server/rate-limit';
import { shadowCompare } from './lib/rbac/shadow';
import { getTrustedRequestIp, loginLimiterIp } from './lib/request-ip';
import { isTinCanEnabled } from './lib/tincan/feature-flag';
import {
    isMaintenanceExemptPath,
    isMaintenanceModeEnabled,
    maintenanceRetryAfterSeconds,
} from './lib/maintenance';

const AUTH_PAGES = ['/login', '/register'];
const PUBLIC_API_PATHS = new Set([
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/logout',
    '/api/auth/google/start',
    '/api/auth/google/callback',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/verify-email',
    '/api/auth/resend-verification',
    '/api/contact',
    '/api/contact/topics',
    '/api/course-finder',
    '/api/cookie-consent',
    '/api/newsletter/subscribe',
    '/api/health',
    '/api/auth/touch',
    // Protected by its own CRON_SECRET check inside the route.
    '/api/cron/enrollment-expiry-reminders',
    '/api/cron/transcripts',
    '/api/cron/purge-deleted-users',
]);
const USER_PROTECTED_PREFIXES = [
    '/dashboard',
    '/my-learning',
    '/my-courses',
    '/my-notes',
    '/training-results',
    '/profile',
    '/notifications',
    '/certificates',
    '/learner-dashboard',
];
const ADMIN_PREFIX = '/admin-dashboard';
const API_ADMIN_PREFIX = '/api/admin';
const MUST_CHANGE_PASSWORD_PAGE = '/profile/change-password';
const MUST_CHANGE_PASSWORD_API = '/api/me/password';
const INSTRUCTOR_ADMIN_ALLOW_PREFIXES = [
    '/admin-dashboard',
    '/admin-dashboard/learn/category',
    '/admin-dashboard/learn/course',
    '/admin-dashboard/learn/learner-status',
    '/admin-dashboard/content',
    '/admin-dashboard/report/learner-status',
    '/admin-dashboard/report/attempt-report',
    '/admin-dashboard/report/examination-score',
    '/admin-dashboard/report/certificate-report',
    '/admin-dashboard/media',
    '/admin-dashboard/builder',
    '/admin-dashboard/e-publication',
    '/admin-dashboard/question-bank',
];
const INSTRUCTOR_ADMIN_ALLOW_API_PATHS = new Set([
    '/api/admin/stats',
    // Read-only template list for instructors; the route keeps writes admin-only.
    '/api/admin/certificate-templates',
]);
// This non-admin endpoint is deliberately explicit: instructors may read
// enrolments only because its handler scopes the query to courses they own.
const INSTRUCTOR_OWN_ENROLLMENT_API_PATHS = new Set(['/api/enrollments']);
const INSTRUCTOR_ADMIN_ALLOW_API_PREFIXES = [
    '/api/admin/courses',
    '/api/admin/media',
    '/api/admin/questionnaires',
    // Question bank: instructors manage only their own banks (checked in the routes).
    '/api/admin/question-bank',
    // Books and lesson packages (Phase 6): own-only checks live in the routes.
    '/api/admin/books',
    '/api/admin/lesson-packages',
    // Phase 5 reports and dashboard: the handlers scope instructors to their own courses.
    // /api/admin/health is NOT listed: it stays admin-only.
    '/api/admin/reports',
    '/api/admin/dashboard',
    // Approve/reject in the instructor's own rounds; the route scopes by course owner.
    '/api/admin/enrollments',
];

const API_RATE_LIMIT_AUTH = {
    windowMs: 10 * 60 * 1000,
    maxAttempts: 30,
};

// Keep in sync with getRequestIp() in src/lib/server/auth.js.
// cf-connecting-ip is client-settable unless the app is only reachable via Cloudflare,
// so it is honoured only when TRUST_CF_CONNECTING_IP=true.
function getRequestIp(request) {
    return getTrustedRequestIp(request);
}

// Normalize only for access-control comparisons.  Routing still receives the
// original URL, but encoded separators/case/repeated slashes cannot evade the
// parked TinCan feature gate.
export function normalizeTinCanPath(pathname) {
    let normalized = String(pathname || '');
    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            const decoded = decodeURIComponent(normalized);
            if (decoded === normalized) break;
            normalized = decoded;
        } catch {
            break;
        }
    }
    normalized = normalized.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    if (!normalized.startsWith('/')) normalized = `/${normalized}`;
    if (normalized.length > 1) normalized = normalized.replace(/\/+$/, '');
    return normalized.toLowerCase();
}

function isTinCanPath(pathname) {
    const normalized = normalizeTinCanPath(pathname);
    const prefixes = [
        '/launch',
        '/content',
        '/admin-dashboard/content',
        '/api/content/upload',
        '/api/content/resolve',
        '/api/xapi',
    ];
    return prefixes.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`));
}

// Anonymous read-only endpoints used by public pages.
function isPublicApiRequest(request, pathname) {
    if (PUBLIC_API_PATHS.has(pathname)) return true;
    if (/^\/api\/assessments\/[^/]+\/score$/.test(pathname)) return request.method === 'POST';
    const isGetOrHead = request.method === 'GET' || request.method === 'HEAD';
    if (isGetOrHead && (pathname === '/api/catalog/courses' || pathname === '/api/search'
        || pathname === '/api/course-reviews/public'
        || pathname === '/api/help/categories' || pathname === '/api/help/popular' || pathname === '/api/help/search'
        || /^\/api\/help\/(?:categories|articles)\/[^/]+$/.test(pathname))) return true;
    if (request.method !== 'GET') return false;
    const params = request.nextUrl.searchParams;
    if (pathname === '/api/courses') return params.get('public') === 'true';
    if (pathname === '/api/course-reviews') return params.has('courseId');
    if (/^\/api\/courses\/\d+$/.test(pathname)) return true;
    if (pathname === '/api/paths' || /^\/api\/paths\/\d+$/.test(pathname)) return true;
    if (/^\/api\/instructors\/\d+$/.test(pathname)) return true;
    if (/^\/api\/assessments\/[^/]+$/.test(pathname)) return true;
    if (/^\/api\/certificates\/verify\/[^/]+$/.test(pathname)) return true;
    if (/^\/api\/media\/stream\/\d+$/.test(pathname)) return true;
    return false;
}

function jsonError(status, message, extraHeaders = {}) {
    const response = NextResponse.json({ error: message }, { status });
    for (const [name, value] of Object.entries(extraHeaders)) {
        response.headers.set(name, String(value));
    }
    return response;
}

function maintenanceApiResponse(retryAfterSeconds) {
    return NextResponse.json(
        { error: { code: 'MAINTENANCE', message: 'The service is temporarily unavailable for maintenance.' } },
        { status: 503, headers: { 'Retry-After': String(retryAfterSeconds) } },
    );
}

function getApiRateLimitConfig(pathname) {
    if (pathname === '/api/auth/login') return { ...API_RATE_LIMIT_AUTH, maxAttempts: 300 };
    if (
        pathname === '/api/auth/register'
        || pathname === '/api/auth/forgot-password'
        || pathname === '/api/auth/reset-password'
    ) {
        return API_RATE_LIMIT_AUTH;
    }
    return null;
}

function isProtectedUserPath(pathname) {
    return USER_PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function isProtectedCourseLearningPath(pathname) {
    return /^\/courses\/[^/]+\/(?:learn|play|quiz|report|questionnaire|complete)(?:\/|$)/.test(pathname);
}

function loginRedirect(request) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    // Only `next` carries the original path + query; the original query
    // must not leak onto /login itself (e.g. /login?tab=pending&next=…).
    url.search = '';
    const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search || ''}`;
    url.searchParams.set('next', nextPath);
    return NextResponse.redirect(url);
}

function dashboardByRole(role) {
    return role === 'admin' || role === 'instructor' ? '/admin-dashboard' : '/dashboard';
}

function isInstructorAllowedAdminPath(pathname) {
    return INSTRUCTOR_ADMIN_ALLOW_PREFIXES.some((prefix) => {
        if (prefix === '/admin-dashboard') return pathname === prefix;
        return pathname === prefix || pathname.startsWith(`${prefix}/`);
    });
}

function isInstructorAllowedAdminApiPath(pathname) {
    return INSTRUCTOR_ADMIN_ALLOW_API_PATHS.has(pathname)
        || INSTRUCTOR_ADMIN_ALLOW_API_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function noStoreResponse() {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
    return response;
}

function mustChangePasswordResponse(request) {
    return NextResponse.json(
        { error: { code: 'MUST_CHANGE_PASSWORD', message: 'กรุณาเปลี่ยนรหัสผ่านก่อนใช้งานระบบ' } },
        { status: 403 },
    );
}

function mustChangePasswordRedirect(request) {
    const destination = request.nextUrl.clone();
    destination.pathname = MUST_CHANGE_PASSWORD_PAGE;
    destination.search = '';
    // Preserve the complete same-origin destination for post-change return.
    // The destination page applies postAuthNext validation before following it.
    destination.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search || ''}`);
    return NextResponse.redirect(destination);
}

function resolveLegacyPhpRoute(request) {
    if (request.nextUrl.pathname !== '/index.php') return null;

    const rawRoute = String(request.nextUrl.searchParams.get('route') || '').trim();
    if (!rawRoute) return '/';

    const normalizedKey = rawRoute
        .replace(/^https?:\/\/[^/]+/i, '')
        .replace(/^\/*/, '')
        .replace(/\?.*$/, '')
        .toLowerCase();

    const legacyAliases = new Map([
        ['login', '/login'],
        ['auth/login', '/login'],
        ['user/login', '/login'],
        ['signin', '/login'],
        ['sign-in', '/login'],
        ['register', '/register'],
        ['signup', '/register'],
        ['sign-up', '/register'],
        ['dashboard', '/dashboard'],
        ['admin', '/admin-dashboard'],
        ['admin/dashboard', '/admin-dashboard'],
        ['courses', '/courses'],
        ['my-learning', '/my-learning'],
    ]);

    if (legacyAliases.has(normalizedKey)) {
        return legacyAliases.get(normalizedKey) || '/';
    }

    try {
        // Normalize both absolute and relative route values safely to same-origin path.
        const parsed = new URL(rawRoute, request.nextUrl.origin);
        const normalizedPath = String(parsed.pathname || '/').startsWith('/')
            ? String(parsed.pathname || '/')
            : `/${String(parsed.pathname || '/').replace(/^\/+/, '')}`;
        const query = parsed.searchParams.toString();
        return query ? `${normalizedPath}?${query}` : normalizedPath;
    } catch {
        const normalized = rawRoute.startsWith('/') ? rawRoute : `/${rawRoute}`;
        return normalized || '/';
    }
}

export async function proxy(request) {
    const requestPathname = request.nextUrl.pathname;
    const pathname = requestPathname.length > 1 ? requestPathname.replace(/\/+$/, '') : requestPathname;
    const isApiRequest = pathname === '/api' || pathname.startsWith('/api/');

    // Query redirects from a server component can arrive after a streamed
    // loading boundary. Normalize the old verification link before rendering.
    if (pathname === '/verify' && request.method === 'GET') {
        const code = String(request.nextUrl.searchParams.get('code') || '').trim();
        if (/^[A-Za-z0-9_-]{16,128}$/.test(code)) {
            const destination = request.nextUrl.clone();
            destination.pathname = `/verify/${encodeURIComponent(code)}`;
            destination.search = '';
            return NextResponse.redirect(destination, 307);
        }
    }

    if (!isTinCanEnabled() && isTinCanPath(pathname)) {
        return new NextResponse(null, { status: 404 });
    }

    const legacyRoute = resolveLegacyPhpRoute(request);
    if (legacyRoute !== null) {
        const destination = request.nextUrl.clone();
        const [legacyPath = '/', legacyQuery = ''] = String(legacyRoute).split('?');
        destination.pathname = legacyPath || '/';

        const mergedQuery = new URLSearchParams(request.nextUrl.searchParams);
        mergedQuery.delete('route');
        if (legacyQuery) {
            const legacyParams = new URLSearchParams(legacyQuery);
            for (const [key, value] of legacyParams.entries()) {
                if (!mergedQuery.has(key)) {
                    mergedQuery.set(key, value);
                }
            }
        }
        destination.search = mergedQuery.toString() ? `?${mergedQuery.toString()}` : '';
        return NextResponse.redirect(destination, 307);
    }

    const logoutMarker = request.cookies.get(LOGOUT_MARKER_COOKIE_NAME)?.value === '1';
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = (!logoutMarker && token) ? await verifySessionToken(token) : null;
    const isAuthenticated = Boolean(session);
    const isAdmin = session?.role === 'admin';

    // A token claim (rather than a database lookup in the proxy) makes the
    // forced-change gate work consistently at the edge.  Password change
    // reissues the token without this claim.
    if (isAuthenticated && session?.mcp === 1) {
        const passwordChangePage = pathname === MUST_CHANGE_PASSWORD_PAGE;
        const permittedApi = pathname === MUST_CHANGE_PASSWORD_API || pathname === '/api/auth/logout' || pathname === '/api/auth/touch';
        if (isApiRequest && !permittedApi) return mustChangePasswordResponse(request);
        if (!isApiRequest && !passwordChangePage && pathname !== '/login') return mustChangePasswordRedirect(request);
    }

    if (isMaintenanceModeEnabled() && !isAdmin && !isMaintenanceExemptPath(pathname)) {
        const retryAfterSeconds = maintenanceRetryAfterSeconds();
        if (isApiRequest) return maintenanceApiResponse(retryAfterSeconds);
        const destination = request.nextUrl.clone();
        destination.pathname = '/maintenance';
        destination.search = '';
        return NextResponse.rewrite(destination, {
            status: 503,
            headers: { 'Retry-After': String(retryAfterSeconds) },
        });
    }

    if (isApiRequest) {
        if (request.method !== 'OPTIONS') {
            const rateConfig = getApiRateLimitConfig(pathname);
            if (rateConfig) {
                const isLogin = pathname === '/api/auth/login';
                const clientIp = getRequestIp(request);
                const ip = isLogin ? loginLimiterIp(clientIp) : clientIp;
                const rate = takeRateLimitToken({
                    key: `api:${pathname}:${ip}`,
                    windowMs: rateConfig.windowMs,
                    maxAttempts: rateConfig.maxAttempts,
                });
                if (!rate.allowed) {
                    return NextResponse.json(
                        { error: { code: 'RATE_LIMITED', message: isLogin ? 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่' : 'มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง' } },
                        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
                    );
                }
            }
        }

        // RBAC shadow mode (RBAC_SHADOW=1): log-only comparison, never a decision.
        const shadow = (allowed) => shadowCompare({ layer: 'proxy', path: pathname, method: request.method, role: isAuthenticated ? session?.role : null, legacyAllowed: allowed });
        const isPublicApi = isPublicApiRequest(request, pathname);
        if (!isPublicApi && !isAuthenticated) {
            shadow(false);
            return jsonError(401, 'Unauthorized');
        }
        if (pathname.startsWith(API_ADMIN_PREFIX) && !isAdmin) {
            const isInstructor = session?.role === 'instructor';
            const instructorAllowedApi = isInstructor && isInstructorAllowedAdminApiPath(pathname);
            if (!instructorAllowedApi) {
                shadow(false);
                return jsonError(403, 'Forbidden');
            }
        }
        if (session?.role === 'instructor' && INSTRUCTOR_OWN_ENROLLMENT_API_PATHS.has(pathname) && request.method !== 'GET') {
            shadow(false);
            return jsonError(403, 'Forbidden');
        }

        shadow(true);
        return NextResponse.next();
    }

    if (AUTH_PAGES.includes(pathname) && isAuthenticated) {
        // Keep login/register accessible when:
        // 1) a `next` target is present (avoid stale-session redirect loops), or
        // 2) `force=1` is present (manual QA/debug to re-open auth form).
        // 3) `loggedOut=1` is present (allow post-logout landing page).
        const forceAuthPage = request.nextUrl.searchParams.get('force') === '1';
        const isLoggedOutLanding = request.nextUrl.searchParams.get('loggedOut') === '1';
        if (request.nextUrl.searchParams.has('next') || forceAuthPage || isLoggedOutLanding) {
            return noStoreResponse();
        }
        const url = request.nextUrl.clone();
        url.pathname = dashboardByRole(session.role);
        url.search = '';
        return NextResponse.redirect(url);
    }

    if (pathname === ADMIN_PREFIX || pathname.startsWith(`${ADMIN_PREFIX}/`)) {
        // RBAC shadow mode (RBAC_SHADOW=1): log-only comparison, never a decision.
        const shadowPage = (allowed) => shadowCompare({ layer: 'page-proxy', path: pathname, method: 'GET', role: isAuthenticated ? session?.role : null, legacyAllowed: allowed });
        if (!isAuthenticated) {
            shadowPage(false);
            return loginRedirect(request);
        }
        const isInstructor = session?.role === 'instructor';
        if (!isAdmin && !(isInstructor && isInstructorAllowedAdminPath(pathname))) {
            shadowPage(false);
            const url = request.nextUrl.clone();
            url.pathname = '/dashboard';
            url.search = '';
            return NextResponse.redirect(url);
        }
        shadowPage(true);
        return NextResponse.next();
    }

    if ((isProtectedUserPath(pathname) || isProtectedCourseLearningPath(pathname)) && !isAuthenticated) {
        return loginRedirect(request);
    }

    if (AUTH_PAGES.includes(pathname)) {
        return noStoreResponse();
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|woff2?|ttf|eot|txt|xml|webmanifest)$).*)',
    ],
};

// Route catalogue: every API route → a module (spec §3) or an explicit tag.
// Deny by default: a route missing here fails src/lib/rbac/routes.test.js.
// Pure data + matching; safe for the edge proxy.
//
// Entry fields
//   p        route pattern ("/api/x/[id]") or prefix ("/api/x/**"); first match wins
//   m        methods (default: all)
//   module   catalogue module; `need` overrides the method default (view/manage/viewAll/manageAll)
//   tag      'public'  — no sign-in at either layer
//            'session' — any signed-in user (own data only; in-handler checks may follow)
//            'learner' — learner baseline only (staff are refused today)
//            'secret'  — cron/secret gate, not role based
//            'flag'    — behind a feature flag (TinCan); not role based while off
//            'mainAdmin' — the built-in ADMIN only (RBAC administration; not grantable)
//   self     module route that also serves the caller's own data to any signed-in user
// Legacy quirks of today's layers, recorded so the switch keeps them on purpose:
//   proxyPublic   the proxy lets anonymous through; the handler checks the session
//   handlerPublic the handler has no session check of its own (relies on the proxy)
//   proxyDeny     roles the proxy refuses although the handler would not
//   proxyNeed     need used by the coarse proxy gate (default 'any')
//   external      handler gate is not role based (same-origin), skipped in comparisons
import { scopeFor, needForMethod, effectivePermissions } from './can';
import { builtInRole } from './catalogue';

const GET = ['GET', 'HEAD'];
const WRITE = ['POST', 'PUT', 'PATCH', 'DELETE'];

export const ROUTE_CATALOGUE = Object.freeze([
    // ---------------------------------------------------------------- public
    ...['/api/auth/forgot-password', '/api/auth/login', '/api/auth/logout', '/api/auth/register', '/api/auth/resend-verification', '/api/auth/reset-password', '/api/auth/google/**', '/api/auth/verify-email']
        .map((p) => ({ p, tag: 'public' })),
    { p: '/api/auth/touch', tag: 'session', proxyPublic: true },
    { p: '/api/auth/me', tag: 'session' },
    { p: '/api/assessments/[slug]/results', tag: 'session' },
    { p: '/api/assessments/[slug]/score', tag: 'public' },
    { p: '/api/assessments/[slug]', tag: 'public' },
    { p: '/api/catalog/**', tag: 'public' },
    { p: '/api/certificates/verify/**', tag: 'public' },
    { p: '/api/contact/**', tag: 'public' },
    { p: '/api/contact', tag: 'public' },
    { p: '/api/cookie-consent', tag: 'public' },
    { p: '/api/course-finder', tag: 'public' },
    { p: '/api/health', tag: 'public' },
    { p: '/api/help/**', tag: 'public' },
    { p: '/api/instructors/**', tag: 'public' },
    { p: '/api/media/stream/**', tag: 'public' },
    { p: '/api/newsletter/**', tag: 'public' },
    { p: '/api/paths/[id]/start', tag: 'session' },
    { p: '/api/paths/**', tag: 'public' },
    { p: '/api/paths', tag: 'public' },
    { p: '/api/search', tag: 'public' },
    { p: '/api/cron/**', tag: 'secret' },
    // TinCan (proxy answers 404 while TINCAN_ENABLED is off).
    { p: '/api/content/upload', tag: 'flag', module: 'uploads' },
    { p: '/api/content/resolve', tag: 'flag' },
    { p: '/api/xapi/statements', tag: 'flag', module: 'lrs', self: true },

    // ---------------------------------------------------------------- signed-in learner data
    { p: '/api/chat', tag: 'session', handlerPublic: true },
    { p: '/api/course-covers/**', tag: 'session', handlerPublic: true },
    { p: '/api/chat-feedback', tag: 'session' },
    { p: '/api/content/progress', tag: 'session' },
    { p: '/api/course-reviews/public', m: GET, tag: 'public' },
    { p: '/api/course-reviews/**', tag: 'session' },
    { p: '/api/course-reviews', tag: 'session' },
    { p: '/api/books/**', tag: 'session' },
    { p: '/api/books', tag: 'session' },
    { p: '/api/lesson-packages/[id]/progress', m: ['POST'], tag: 'session', external: 'same-origin (sendBeacon)' },
    { p: '/api/lesson-packages/**', tag: 'session' },
    { p: '/api/learning/**', tag: 'session' },
    { p: '/api/me/**', tag: 'session' },
    { p: '/api/media/progress', tag: 'session' },
    { p: '/api/media-courses/**', tag: 'session' },
    { p: '/api/my-learning-summary', tag: 'session' },
    { p: '/api/notifications', tag: 'session' },
    { p: '/api/quizzes/**', tag: 'session' },
    { p: '/api/quizzes', tag: 'session' },
    { p: '/api/notes/**', tag: 'learner' },
    { p: '/api/notes', tag: 'learner' },
    { p: '/api/enroll/qr', tag: 'session', external: 'same-origin' },
    { p: '/api/enrollments/[id]/cancel', tag: 'session' },
    { p: '/api/enrollments/batch', module: 'enrolments', need: 'manageAll' },
    { p: '/api/enrollments/qr-token', module: 'enrolments' },
    { p: '/api/enrollments', m: GET, tag: 'session' },
    { p: '/api/enrollments', m: WRITE, tag: 'session', proxyDeny: ['instructor'] },
    { p: '/api/certificates/[code]/**', tag: 'session' },
    { p: '/api/certificates', m: GET, tag: 'session' },
    { p: '/api/certificates', m: WRITE, module: 'certificates', need: 'manageAll' },
    { p: '/api/reports/my-course', tag: 'session' },
    { p: '/api/uploads/image', m: GET, tag: 'session' },
    { p: '/api/uploads/image', m: WRITE, module: 'uploads' },
    { p: '/api/users/profile/avatar', tag: 'session' },
    { p: '/api/users/profile', module: 'users', self: true },

    // ---------------------------------------------------------------- course catalogue and authoring outside /api/admin
    { p: '/api/categories/reorder', module: 'course_categories' },
    { p: '/api/categories', m: GET, tag: 'session' },
    { p: '/api/categories', m: WRITE, module: 'course_categories' },
    { p: '/api/courses/sections', module: 'courses' },
    { p: '/api/courses/[id]/companions', tag: 'session' },
    { p: '/api/courses/[id]/questionnaire', m: GET, tag: 'session' },
    { p: '/api/courses/[id]/questionnaire', m: WRITE, tag: 'learner' },
    { p: '/api/courses/[id]', tag: 'public' },
    { p: '/api/courses', module: 'courses' },
    // Owner decision 5 (rbac.md §0): ids and names of groups for round restrictions.
    { p: '/api/groups/options', module: 'courses', need: 'view' },
    { p: '/api/groups/**', module: 'groups' },
    { p: '/api/groups', module: 'groups' },
    { p: '/api/users/**', module: 'users' },
    { p: '/api/users', module: 'users' },

    // ---------------------------------------------------------------- reports outside /api/admin
    { p: '/api/reports/ai-feedback', module: 'ai_insights' },
    { p: '/api/reports/ai-insight-weekly', module: 'ai_insights' },
    { p: '/api/reports/chat-analytics', module: 'ai_insights' },
    { p: '/api/reports/chat-kb', m: ['DELETE'], module: 'chat_kb', need: 'manageAll' },
    { p: '/api/reports/chat-kb', module: 'chat_kb' },

    // ---------------------------------------------------------------- /api/admin
    // RBAC administration: the built-in ADMIN only, never grantable (owner decision 2).
    { p: '/api/admin/groups/**', tag: 'mainAdmin' },
    { p: '/api/admin/rbac/**', tag: 'mainAdmin' },
    { p: '/api/admin/assessments/**', module: 'assessments' },
    { p: '/api/admin/assessments', module: 'assessments' },
    { p: '/api/admin/audit/**', module: 'audit_log' },
    { p: '/api/admin/audit', module: 'audit_log' },
    { p: '/api/admin/books/**', module: 'books' },
    { p: '/api/admin/books', module: 'books' },
    { p: '/api/admin/certificate-templates', module: 'certificate_templates' },
    // Only the list is open to instructors at the proxy today.
    { p: '/api/admin/certificate-templates/**', module: 'certificate_templates', need: 'manage', proxyNeed: 'manage' },
    { p: '/api/admin/contact-messages/**', module: 'contact_messages' },
    { p: '/api/admin/contact-messages', module: 'contact_messages' },
    { p: '/api/admin/cookie-consent-logs', module: 'system' },
    { p: '/api/admin/courses/certificates', module: 'certificates', need: 'manage' },
    { p: '/api/admin/courses/[id]/certificate-template', module: 'certificate_templates' },
    { p: '/api/admin/courses/[id]/enrolment-candidates', module: 'enrolments' },
    { p: '/api/admin/courses/**', module: 'courses' },
    { p: '/api/admin/courses', module: 'courses' },
    { p: '/api/admin/dashboard', module: 'dashboard' },
    { p: '/api/admin/stats', module: 'dashboard' },
    { p: '/api/admin/enrollments/**', module: 'enrolments' },
    { p: '/api/admin/health', module: 'system' },
    { p: '/api/admin/lesson-packages/**', module: 'lesson_packages' },
    { p: '/api/admin/lesson-packages', module: 'lesson_packages' },
    { p: '/api/admin/lrs/**', module: 'lrs' },
    { p: '/api/admin/media/categories', module: 'media_categories' },
    { p: '/api/admin/media/categories/**', module: 'media_categories', need: 'manage' },
    { p: '/api/admin/media/**', module: 'media' },
    { p: '/api/admin/question-bank/**', module: 'question_bank' },
    { p: '/api/admin/questionnaires/**', module: 'questionnaires' },
    { p: '/api/admin/questionnaires', module: 'questionnaires' },
    { p: '/api/admin/reports/**', module: 'reports' },
    { p: '/api/admin/users/**', module: 'users' },
]);

function patternRegex(pattern) {
    const prefix = pattern.endsWith('/**');
    const body = (prefix ? pattern.slice(0, -3) : pattern)
        .split('/')
        .map((part) => (/^\[\.\.\..+\]$/.test(part) ? '.+' : /^\[.+\]$/.test(part) ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        .join('/');
    return new RegExp(`^${body}${prefix ? '(?:/.+)' : ''}$`);
}
const COMPILED = ROUTE_CATALOGUE.map((entry) => ({ ...entry, re: patternRegex(entry.p) }));

/** The catalogue entry for a route pattern or a real pathname + method, or null. */
export function routeEntry(path, method = 'GET') {
    const verb = String(method || 'GET').toUpperCase();
    return COMPILED.find((entry) => entry.re.test(path) && (!entry.m || entry.m.includes(verb))) || null;
}

/** The need of a request against an entry. */
export const entryNeed = (entry, method) => entry.need || needForMethod(method);

/**
 * What can() says the HANDLER layer decides for a built-in role (null =
 * anonymous), with that role's baseline or a loaded permission set (groups).
 * 'allow' | 'deny' | 'skip' (not role based).
 */
export function predictHandler(entry, method, role, { permissions, groups = [] } = {}) {
    if (!entry || entry.tag === 'flag' || entry.tag === 'secret' || entry.external) return 'skip';
    if (entry.tag === 'public' || entry.handlerPublic) return 'allow';
    if (!role) return 'deny';
    if (entry.tag === 'session') return 'allow';
    if (entry.tag === 'learner') return builtInRole(role) === 'learner' ? 'allow' : 'deny';
    if (entry.tag === 'mainAdmin') return builtInRole(role) === 'admin' ? 'allow' : 'deny';
    if (entry.self) return 'allow';
    const effective = permissions || effectivePermissions({ role, groups });
    return scopeFor(effective, entry.module, entryNeed(entry, method)) !== 'none' ? 'allow' : 'deny';
}

/** What can() says the coarse PROXY layer decides (token claims only). */
export function predictProxy(entry, path, role, { permissions, groups = [] } = {}) {
    if (!entry || entry.tag === 'flag') return 'skip';
    const admin = /^\/api\/admin(?:\/|$)/.test(path);
    if (!admin) {
        if (entry.tag === 'public' || entry.tag === 'secret' || entry.proxyPublic) return 'allow';
        if (!role) return 'deny';
        return entry.proxyDeny?.includes(builtInRole(role)) ? 'deny' : 'allow';
    }
    if (!role) return 'deny';
    if (!entry.module) return builtInRole(role) === 'admin' ? 'allow' : 'deny';
    const effective = permissions || effectivePermissions({ role, groups });
    return scopeFor(effective, entry.module, entry.proxyNeed || 'any') !== 'none' ? 'allow' : 'deny';
}

// Admin page catalogue (RBAC phase 1c): every /admin-dashboard page → module.
// Pure and edge-safe (used by src/proxy.js and the page guards in shadow mode).
//   need       need checked by both page layers (default 'any': some access to the module)
//   proxyNeed  / guardNeed  per-layer overrides where today's layers differ
//   flag       behind a feature flag (TinCan) — not role based
// Quirks noted here are today's behaviour, kept on purpose until the switch;
// the ones marked "§1.1" are the nav/server conflicts listed in rbac.md.
import { effectivePermissions, scopeFor } from './can';

export const PAGE_CATALOGUE = Object.freeze([
    { p: '/admin-dashboard/builder', module: 'lesson_packages' },
    { p: '/admin-dashboard/connection', module: 'system' },
    { p: '/admin-dashboard/content', module: 'uploads', flag: 'tincan' },
    { p: '/admin-dashboard/e-publication/**', module: 'books' },
    { p: '/admin-dashboard/e-publication', module: 'books' },
    { p: '/admin-dashboard/group/**', module: 'groups' },
    { p: '/admin-dashboard/group', module: 'groups' },
    { p: '/admin-dashboard/learn/batch-enrollment', module: 'enrolments', need: 'manageAll' },
    { p: '/admin-dashboard/learn/category', module: 'course_categories' },
    { p: '/admin-dashboard/learn/certificate-request', module: 'certificates', need: 'manage' },
    { p: '/admin-dashboard/learn/certificate-template', module: 'certificate_templates', need: 'manage' },
    { p: '/admin-dashboard/learn/course/**', module: 'courses' },
    { p: '/admin-dashboard/learn/course', module: 'courses' },
    { p: '/admin-dashboard/learn/enrollment', module: 'enrolments', need: 'manageAll' },
    { p: '/admin-dashboard/learn/learner-status', module: 'reports' },
    // §1.1: the API lets instructors manage their own questionnaires; the page is admin-only.
    { p: '/admin-dashboard/learn/questionnaire', module: 'questionnaires', need: 'manageAll' },
    { p: '/admin-dashboard/manage-user/**', module: 'users' },
    // Quirk: the proxy lets instructors in (media prefix); the page guard is admin-only.
    { p: '/admin-dashboard/media/categories', module: 'media_categories', proxyNeed: 'any', guardNeed: 'manage' },
    { p: '/admin-dashboard/media/**', module: 'media' },
    { p: '/admin-dashboard/media', module: 'media' },
    { p: '/admin-dashboard/question-bank', module: 'question_bank' },
    { p: '/admin-dashboard/report/ai-feedback', module: 'ai_insights' },
    { p: '/admin-dashboard/report/ai-insight-weekly', module: 'ai_insights' },
    { p: '/admin-dashboard/report/chat-analytics', module: 'ai_insights' },
    // §1.1: the API lets instructors read and add chat-KB entries; the page is admin-only.
    { p: '/admin-dashboard/report/chat-kb', module: 'chat_kb', need: 'manageAll' },
    { p: '/admin-dashboard/report/audit-log', module: 'audit_log' },
    { p: '/admin-dashboard/report/cookie-consent', module: 'system' },
    { p: '/admin-dashboard/report/lrs-viewer', module: 'lrs' },
    { p: '/admin-dashboard/report/**', module: 'reports' },
    { p: '/admin-dashboard', module: 'dashboard' },
]);

function patternRegex(pattern) {
    const prefix = pattern.endsWith('/**');
    const body = (prefix ? pattern.slice(0, -3) : pattern).split('/').map((part) => (/^\[.+\]$/.test(part) ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/');
    return new RegExp(`^${body}${prefix ? '(?:/.+)' : ''}$`);
}
const COMPILED = PAGE_CATALOGUE.map((entry) => ({ ...entry, re: patternRegex(entry.p) }));

/** The entry for a page pattern or a real admin path, or null (deny by default). */
export function pageEntry(path) {
    return COMPILED.find((entry) => entry.re.test(path)) || null;
}

function allows(entry, role, need, permissions) {
    const effective = permissions || effectivePermissions({ role });
    return scopeFor(effective, entry.module, need || entry.need || 'any') !== 'none';
}

/** Proxy page gate (token claims): 'allow' | 'deny' | 'skip'. */
export function predictPageProxy(entry, role, permissions) {
    if (!entry || entry.flag) return 'skip';
    if (!role) return 'deny';
    return allows(entry, role, entry.proxyNeed, permissions) ? 'allow' : 'deny';
}

/** Page guard (requireStaff / requireAdminPage / requireAdminOnlyAccess): 'allow' | 'deny' | 'skip'. */
export function predictPageGuard(entry, role, permissions) {
    if (!entry || entry.flag) return 'skip';
    if (!role) return 'deny';
    return allows(entry, role, entry.guardNeed, permissions) ? 'allow' : 'deny';
}

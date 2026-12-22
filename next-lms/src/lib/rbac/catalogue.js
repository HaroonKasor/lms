// RBAC module catalogue and built-in baseline (docs/specs/rbac.md §3, §4).
// Pure data: no database, no Next.js. Safe to import from the edge proxy.
//
// A level is stored per module (groups use the four levels); it is evaluated as
// two scopes (spec §2.1, NIST Core RBAC union / Moodle "ALLOW wins"):
//   read  — none | own | all      write — none | own | all

export const LEVELS = Object.freeze(['off', 'view', 'manage_own', 'manage_all']);
export const SCOPES = Object.freeze(['none', 'own', 'all']);

/** Level → { read, write } (spec §2.1). */
export const LEVEL_SCOPES = Object.freeze({
    off: Object.freeze({ read: 'none', write: 'none' }),
    view: Object.freeze({ read: 'all', write: 'none' }),
    manage_own: Object.freeze({ read: 'own', write: 'own' }),
    manage_all: Object.freeze({ read: 'all', write: 'all' }),
});

/**
 * Own rules (spec §3): C = created by the user, A = assigned course instructor,
 * CA = either. `none` = the module has no "own" records.
 */
export const OWN_RULES = Object.freeze({ C: 'created', A: 'assigned', CA: 'created_or_assigned', NONE: 'none' });

const m = (key, category, levels, own) => Object.freeze({ key, category, levels: Object.freeze(levels), own });
const ALL4 = ['off', 'view', 'manage_own', 'manage_all'];
const NO_OWN = ['off', 'view', 'manage_all'];
const READ_ONLY_OWN = ['off', 'manage_own', 'manage_all'];

/** The modules a group grant can name (spec §3; `assessments` and `chat_kb` added in phase 1a from the route inventory). */
export const MODULES = Object.freeze({
    dashboard: m('dashboard', 'core', READ_ONLY_OWN, OWN_RULES.A),
    users: m('users', 'people', NO_OWN, OWN_RULES.NONE),
    groups: m('groups', 'people', NO_OWN, OWN_RULES.NONE),
    course_categories: m('course_categories', 'learning', NO_OWN, OWN_RULES.NONE),
    courses: m('courses', 'learning', ALL4, OWN_RULES.C),
    enrolments: m('enrolments', 'learning', ALL4, OWN_RULES.C),
    certificates: m('certificates', 'learning', ALL4, OWN_RULES.CA),
    certificate_templates: m('certificate_templates', 'learning', NO_OWN, OWN_RULES.NONE),
    questionnaires: m('questionnaires', 'learning', ALL4, OWN_RULES.C),
    question_bank: m('question_bank', 'testbank', ALL4, OWN_RULES.C),
    assessments: m('assessments', 'testbank', NO_OWN, OWN_RULES.NONE),
    media: m('media', 'content', ALL4, OWN_RULES.C),
    media_categories: m('media_categories', 'content', NO_OWN, OWN_RULES.NONE),
    books: m('books', 'content', ALL4, OWN_RULES.C),
    lesson_packages: m('lesson_packages', 'content', ALL4, OWN_RULES.C),
    uploads: m('uploads', 'content', ['off', 'manage_own', 'manage_all'], OWN_RULES.C),
    reports: m('reports', 'reports', READ_ONLY_OWN, OWN_RULES.A),
    lrs: m('lrs', 'reports', ['off', 'view'], OWN_RULES.NONE),
    audit_log: m('audit_log', 'system', ['off', 'view'], OWN_RULES.NONE),
    ai_insights: m('ai_insights', 'reports', NO_OWN, OWN_RULES.NONE),
    chat_kb: m('chat_kb', 'reports', ALL4, OWN_RULES.C),
    contact_messages: m('contact_messages', 'system', NO_OWN, OWN_RULES.NONE),
    system: m('system', 'system', NO_OWN, OWN_RULES.NONE),
});
export const MODULE_KEYS = Object.freeze(Object.keys(MODULES));

const pair = (read, write) => Object.freeze({ read, write });
const NONE = pair('none', 'none');

/**
 * Built-in baseline (spec §4), as exact scope pairs so today's behaviour is
 * reproduced even where no single level fits (instructor certificates: read
 * own, write none). Locked: groups can only ADD to it.
 */
export const BUILT_IN_BASELINE = Object.freeze({
    admin: Object.freeze(Object.fromEntries(MODULE_KEYS.map((key) => [key, pair('all', 'all')]))),
    instructor: Object.freeze({
        ...Object.fromEntries(MODULE_KEYS.map((key) => [key, NONE])),
        dashboard: pair('own', 'none'),
        courses: pair('own', 'own'),
        enrolments: pair('own', 'own'),
        certificates: pair('own', 'none'),
        certificate_templates: pair('all', 'none'),
        questionnaires: pair('own', 'own'),
        question_bank: pair('own', 'own'),
        media: pair('own', 'own'),
        media_categories: pair('all', 'none'),
        books: pair('own', 'own'),
        lesson_packages: pair('own', 'own'),
        uploads: pair('own', 'own'),
        reports: pair('own', 'own'),
        course_categories: pair('all', 'none'),
        chat_kb: pair('all', 'own'),
    }),
    learner: Object.freeze(Object.fromEntries(MODULE_KEYS.map((key) => [key, NONE]))),
});

/** Session role ("admin" | "instructor" | "learner") of the built-in baseline. */
export function builtInRole(role) {
    const value = String(role || '').toLowerCase();
    return value === 'admin' || value === 'instructor' ? value : 'learner';
}

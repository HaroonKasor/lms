/** @jest-environment node */
// RBAC phase 1a: the pure evaluator (docs/specs/rbac.md §2, §5).
import { BUILT_IN_BASELINE, LEVEL_SCOPES, LEVELS, MODULE_KEYS, MODULES, builtInRole } from './catalogue';
import { MATCH_NOTHING, can, effectivePermissions, needForMethod, scopeFor, scopeWhere } from './can';

const RANK = { none: 0, own: 1, all: 2 };

describe('levels', () => {
    test('the four levels map to read/write scopes (spec §2.1)', () => {
        expect(LEVEL_SCOPES).toEqual({
            off: { read: 'none', write: 'none' },
            view: { read: 'all', write: 'none' },
            manage_own: { read: 'own', write: 'own' },
            manage_all: { read: 'all', write: 'all' },
        });
    });

    test('every module offers off, and only real levels', () => {
        for (const definition of Object.values(MODULES)) {
            expect(definition.levels[0]).toBe('off');
            for (const level of definition.levels) expect(LEVELS).toContain(level);
        }
    });
});

describe('built-in baseline (zero behaviour change)', () => {
    test.each(['admin', 'instructor', 'learner'])('%s with no groups is exactly the baseline', (role) => {
        expect(effectivePermissions({ role })).toEqual(BUILT_IN_BASELINE[role]);
    });

    test('admin is all/all everywhere; learner none everywhere', () => {
        for (const key of MODULE_KEYS) {
            expect(BUILT_IN_BASELINE.admin[key]).toEqual({ read: 'all', write: 'all' });
            expect(BUILT_IN_BASELINE.learner[key]).toEqual({ read: 'none', write: 'none' });
        }
    });

    test('instructor baseline matches spec §4', () => {
        const i = BUILT_IN_BASELINE.instructor;
        for (const key of ['courses', 'enrolments', 'questionnaires', 'question_bank', 'media', 'books', 'lesson_packages']) expect(i[key]).toEqual({ read: 'own', write: 'own' });
        expect(i.certificates).toEqual({ read: 'own', write: 'none' });
        expect(i.dashboard).toEqual({ read: 'own', write: 'none' });
        for (const key of ['course_categories', 'certificate_templates', 'media_categories']) expect(i[key]).toEqual({ read: 'all', write: 'none' });
        for (const key of ['users', 'groups', 'assessments', 'lrs', 'audit_log', 'ai_insights', 'contact_messages', 'system']) expect(i[key]).toEqual({ read: 'none', write: 'none' });
    });

    test('the baseline cannot be mutated', () => {
        expect(Object.isFrozen(BUILT_IN_BASELINE.admin)).toBe(true);
        expect(() => { 'use strict'; BUILT_IN_BASELINE.learner.users = { read: 'all', write: 'all' }; }).toThrow();
    });

    test.each([['ADMIN', 'admin'], ['instructor', 'instructor'], ['learner', 'learner'], ['', 'learner'], [undefined, 'learner'], ['root', 'learner']])('builtInRole(%p) = %p (unknown roles fall back to the least privilege)', (input, output) => {
        expect(builtInRole(input)).toBe(output);
    });
});

describe('group grants: union with the baseline (NIST Core RBAC; Moodle ALLOW wins)', () => {
    test.each(MODULE_KEYS.flatMap((key) => MODULES[key].levels.map((level) => [key, level])))('a learner in a group granting %s=%s gets exactly that level', (key, level) => {
        const permissions = effectivePermissions({ role: 'learner', groups: [{ grants: { [key]: level } }] });
        expect(permissions[key]).toEqual(LEVEL_SCOPES[level]);
    });

    test('per-dimension max: view + manage_own = read all, write own', () => {
        const permissions = effectivePermissions({ role: 'learner', groups: [{ grants: { courses: 'view' } }, { grants: { courses: 'manage_own' } }] });
        expect(permissions.courses).toEqual({ read: 'all', write: 'own' });
    });

    test('a group can never lower the baseline', () => {
        const admin = effectivePermissions({ role: 'admin', groups: [{ grants: { users: 'off', courses: 'view' } }] });
        expect(admin.users).toEqual({ read: 'all', write: 'all' });
        expect(admin.courses).toEqual({ read: 'all', write: 'all' });
        const instructor = effectivePermissions({ role: 'instructor', groups: [{ grants: { courses: 'off', certificates: 'view' } }] });
        expect(instructor.courses).toEqual({ read: 'own', write: 'own' });
        expect(instructor.certificates).toEqual({ read: 'all', write: 'none' });
    });

    test('inactive groups, unknown modules and levels a module does not offer grant nothing', () => {
        const permissions = effectivePermissions({
            role: 'learner',
            groups: [
                { active: false, grants: { users: 'manage_all' } },
                { grants: { not_a_module: 'manage_all', dashboard: 'view', lrs: 'manage_all', users: 'superuser' } },
                null,
                { grants: null },
            ],
        });
        expect(permissions).toEqual(BUILT_IN_BASELINE.learner);
    });

    test('the union is commutative (group order does not matter)', () => {
        const groups = [{ grants: { media: 'view', books: 'manage_own' } }, { grants: { media: 'manage_own', books: 'off' } }];
        expect(effectivePermissions({ role: 'learner', groups })).toEqual(effectivePermissions({ role: 'learner', groups: [...groups].reverse() }));
    });

    test('exhaustive pairs: the union of two levels is the per-dimension max', () => {
        for (const a of LEVELS) {
            for (const b of LEVELS) {
                const got = effectivePermissions({ role: 'learner', groups: [{ grants: { courses: a } }, { grants: { courses: b } }] }).courses;
                const pick = (x, y) => (RANK[x] >= RANK[y] ? x : y);
                expect(got).toEqual({ read: pick(LEVEL_SCOPES[a].read, LEVEL_SCOPES[b].read), write: pick(LEVEL_SCOPES[a].write, LEVEL_SCOPES[b].write) });
            }
        }
    });
});

describe('scopeFor / can', () => {
    const p = { courses: { read: 'all', write: 'own' }, books: { read: 'own', write: 'none' }, users: { read: 'none', write: 'none' } };

    test.each([
        ['courses', 'view', 'all'], ['courses', 'manage', 'own'], ['courses', 'viewAll', 'all'], ['courses', 'manageAll', 'none'], ['courses', 'any', 'all'],
        ['books', 'view', 'own'], ['books', 'manage', 'none'], ['books', 'viewAll', 'none'], ['books', 'any', 'own'],
        ['users', 'view', 'none'], ['users', 'any', 'none'], ['nope', 'view', 'none'],
    ])('scopeFor(%s, %s) = %s', (module, need, scope) => {
        expect(scopeFor(p, module, need)).toBe(scope);
    });

    test('can() answers true / false / "own", and decides own records through the module rule', () => {
        expect(can(p, 'courses', 'view')).toBe(true);
        expect(can(p, 'users', 'view')).toBe(false);
        expect(can(p, 'courses', 'manage')).toBe('own');
        const owns = (course) => course.createdById === 7;
        expect(can(p, 'courses', 'manage', { resource: { createdById: 7 }, owns })).toBe(true);
        expect(can(p, 'courses', 'manage', { resource: { createdById: 8 }, owns })).toBe(false);
        // An "own" scope with a resource but no ownership test is a deny (fail closed).
        expect(can(p, 'courses', 'manage', { resource: { createdById: 7 } })).toBe(false);
        expect(can(null, 'courses', 'view')).toBe(false);
    });

    test.each([['GET', 'view'], ['HEAD', 'view'], ['OPTIONS', 'view'], ['POST', 'manage'], ['PUT', 'manage'], ['PATCH', 'manage'], ['DELETE', 'manage'], ['get', 'view'], [undefined, 'manage']])('needForMethod(%p) = %p', (method, need) => {
        expect(needForMethod(method)).toBe(need);
    });
});

describe('scopeWhere', () => {
    const instructor = effectivePermissions({ role: 'instructor' });

    test('all → {} ; none → matches nothing', () => {
        expect(scopeWhere(effectivePermissions({ role: 'admin' }), 'courses', 'view', 1)).toEqual({});
        expect(scopeWhere(instructor, 'users', 'view', 9)).toBe(MATCH_NOTHING);
    });

    test('own, rule C (created by): the creator column', () => {
        expect(scopeWhere(instructor, 'courses', 'manage', 9)).toEqual({ createdById: 9 });
        expect(scopeWhere(instructor, 'books', 'view', 9, { createdBy: 'created_by' })).toEqual({ created_by: 9 });
    });

    test('own, rule A (assigned instructor) and CA (either)', () => {
        expect(scopeWhere(instructor, 'reports', 'view', 9)).toEqual({ course: { course_instructors: { some: { userId: 9 } } } });
        expect(scopeWhere(instructor, 'certificates', 'view', 9, { course: 'courses' })).toEqual({ OR: [{ courses: { createdById: 9 } }, { courses: { course_instructors: { some: { userId: 9 } } } }] });
    });

    test('a module without own records never yields an owner filter', () => {
        const permissions = { system: { read: 'own', write: 'own' } };
        expect(scopeWhere(permissions, 'system', 'view', 9)).toBe(MATCH_NOTHING);
    });
});

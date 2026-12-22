import { bulkGroupOutcome, bulkGroupPlan } from './bulkGroups';
import { attributions, hasAccess, normaliseModules, sourceScopes } from './effective';

const baseline = (read, write) => ({ type: 'baseline', role: 'instructor', read, write });
const group = (name, level, groupId = 7) => ({ type: 'group', groupId, name, level });

describe('effective permissions (R3.1)', () => {
    test('source scopes: baseline pair, group level, junk', () => {
        expect(sourceScopes(baseline('own', 'none'))).toEqual({ read: 'own', write: 'none' });
        expect(sourceScopes(group('A', 'view'))).toEqual({ read: 'all', write: 'none' });
        expect(sourceScopes(group('A', 'nope'))).toEqual({ read: 'none', write: 'none' });
        expect(sourceScopes(null)).toEqual({ read: 'none', write: 'none' });
    });

    test('one source for both scopes → plain chip', () => {
        const [mod] = normaliseModules({ modules: [{ key: 'enrolments', category: 'learning', read: 'all', write: 'all', sources: [baseline('own', 'own'), group('ผู้ช่วยจัดการคอร์ส', 'manage_all')] }] });
        expect(attributions(mod)).toEqual([{ kind: 'group', role: undefined, name: 'ผู้ช่วยจัดการคอร์ส', groupId: 7 }]);
    });

    test('different sources per scope → "ดู:" then "แก้ไข:" chips (Figma: คอร์ส)', () => {
        const [mod] = normaliseModules({ modules: [{ key: 'courses', category: 'learning', read: 'all', write: 'own', sources: [baseline('own', 'own'), group('ผู้ช่วยจัดการคอร์ส', 'view')] }] });
        expect(attributions(mod)).toEqual([
            { kind: 'group', role: undefined, name: 'ผู้ช่วยจัดการคอร์ส', groupId: 7, dimension: 'read' },
            { kind: 'role', role: 'instructor', name: undefined, groupId: null, dimension: 'write' },
        ]);
    });

    test('read only from two groups → both plain; no access → no chips; junk rows dropped', () => {
        const mods = normaliseModules({
            modules: [
                { key: 'reports', category: 'reports', read: 'all', write: 'none', sources: [group('ทีมตรวจรายงาน', 'manage_all', 1), group('ผู้ช่วยจัดการคอร์ส', 'manage_all', 2)] },
                { key: 'users', category: 'people', read: 'none', write: 'none', sources: [] },
                { key: '', read: 'all' },
                null,
            ],
        });
        expect(mods).toHaveLength(2);
        expect(attributions(mods[0]).map((chip) => chip.name)).toEqual(['ทีมตรวจรายงาน', 'ผู้ช่วยจัดการคอร์ส']);
        expect(attributions(mods[1])).toEqual([]);
        expect(mods.map(hasAccess)).toEqual([true, false]);
    });
});

describe('bulk group membership (R4.2 / R4.3)', () => {
    const users = [
        { id: 1, username: 'a', groups: ['TEAM'] },
        { id: 2, username: 'b', groups: ['LEARNER'] },
        { id: 3, username: 'demo-instructor', groups: [] },
        { id: 4, username: 'c', groups: [] },
    ];

    test('pre-check: members are skipped when adding, non-members when removing', () => {
        expect(bulkGroupPlan(users, 'team', 'add').map((row) => [row.user.id, row.action, row.reason])).toEqual([
            [1, 'skip', 'already'],
            [2, 'run', undefined],
            [3, 'run', undefined],
            [4, 'run', undefined],
        ]);
        expect(bulkGroupPlan(users, 'TEAM', 'remove').filter((row) => row.action === 'run').map((row) => row.user.id)).toEqual([1]);
    });

    test('outcome: done, demo refusal is a skip with the server message, other errors fail', () => {
        const plan = bulkGroupPlan(users, 'TEAM', 'add');
        const results = [
            { item: plan[1], result: { ok: true, status: 200 } },
            { item: plan[2], result: { ok: false, status: 403, error: { code: 'DEMO_PROTECTED', message: 'บัญชีเดโมถูกล็อก ไม่สามารถเปลี่ยนกลุ่มที่มีสิทธิ์ได้' } } },
            { item: plan[3], result: { ok: false, status: 500, error: { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง' } } },
        ];
        expect(bulkGroupOutcome(plan, results)).toEqual([
            { user: users[0], state: 'skip', reason: 'already' },
            { user: users[1], state: 'done' },
            { user: users[2], state: 'skip', reason: 'DEMO_PROTECTED', message: 'บัญชีเดโมถูกล็อก ไม่สามารถเปลี่ยนกลุ่มที่มีสิทธิ์ได้' },
            { user: users[3], state: 'failed', reason: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง' },
        ]);
    });
});

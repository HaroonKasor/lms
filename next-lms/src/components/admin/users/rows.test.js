import {
    canActivate,
    canSuspend,
    errorText,
    fieldErrorFrom,
    filterPreview,
    filterUsers,
    formPayload,
    lastLoginText,
    liveUsers,
    parseQuery,
    previewTotals,
    queryToSearch,
    statusOf,
    summariseNames,
    updatePayload,
    validateForm,
    EMPTY_FORM,
} from './rows';

const user = (over = {}) => ({
    id: 1,
    username: 'somchai.j',
    email: 'somchai@example.test',
    fullName: 'สมชาย ใจดี',
    phone: '0812345678',
    avatar: '/uploads/a.png',
    role: 'learner',
    groups: ['LEARNER'],
    status: 'active',
    updatedAt: null,
    ...over,
});

describe('status and live users', () => {
    test('statusOf folds inactive/unknown into suspended, keeps closed and pending', () => {
        expect(statusOf(user())).toBe('active');
        expect(statusOf(user({ status: 'inactive' }))).toBe('suspended');
        expect(statusOf(user({ status: 'weird' }))).toBe('suspended');
        expect(statusOf(user({ status: 'closed' }))).toBe('closed');
        expect(statusOf(user({ status: 'pending' }))).toBe('pending');
    });

    test('liveUsers drops trashed ids and purged placeholders', () => {
        const list = [user({ id: 1 }), user({ id: 2 }), user({ id: 3, username: 'purged-3', email: 'purged-3@invalid' })];
        expect(liveUsers(list, new Set([2])).map((row) => row.id)).toEqual([1]);
        expect(liveUsers(null)).toEqual([]);
    });

    test('bulk eligibility', () => {
        expect(canSuspend(user())).toBe(true);
        expect(canSuspend(user({ status: 'closed' }))).toBe(false);
        expect(canActivate(user({ status: 'suspended' }))).toBe(true);
        expect(canActivate(user({ status: 'closed' }))).toBe(false);
    });
});

describe('query', () => {
    test('parseQuery accepts known values only and never echoes junk', () => {
        const q = parseQuery({ role: 'root', status: 'trash', group: '<script>', page: '999999', sort: 'name-desc', q: 'x'.repeat(200) });
        expect(q.role).toBe('');
        expect(q.status).toBe('trash');
        expect(q.group).toBe('');
        expect(q.page).toBe(10000);
        expect(q.sort).toEqual({ key: 'name', direction: 'desc' });
        expect(q.q).toHaveLength(100);
    });

    test('queryToSearch round-trips', () => {
        const q = { q: 'สมชาย', role: 'admin', group: 'LEARNER', status: 'active', page: 2, sort: { key: 'lastLogin', direction: 'asc' } };
        expect(parseQuery(new URLSearchParams(queryToSearch(q).slice(1)))).toEqual(q);
        expect(queryToSearch({ q: '', role: '', group: '', status: '', page: 1, sort: null })).toBe('');
    });

    test('filterUsers searches name, username, email and phone; filters role / group / status', () => {
        const list = [
            user({ id: 1, fullName: 'วิภา รักษ์งาน', username: 'wipa', email: 'w@example.test' }),
            user({ id: 2, fullName: 'Anucha P', username: 'anucha', role: 'admin', groups: ['ADMINISTRATOR'], status: 'suspended' }),
        ];
        const base = { q: '', role: '', group: '', status: '', page: 1, sort: null };
        expect(filterUsers(list, { ...base, q: 'ANUCHA' }).map((r) => r.id)).toEqual([2]);
        expect(filterUsers(list, { ...base, role: 'admin' }).map((r) => r.id)).toEqual([2]);
        expect(filterUsers(list, { ...base, group: 'ADMINISTRATOR' }).map((r) => r.id)).toEqual([2]);
        expect(filterUsers(list, { ...base, status: 'active' }).map((r) => r.id)).toEqual([1]);
        // default sort: by name with the Thai collator (Thai before Latin)
        expect(filterUsers(list, base).map((r) => r.id)).toEqual([1, 2]);
        expect(filterUsers(list, { ...base, sort: { key: 'name', direction: 'desc' } }).map((r) => r.id)).toEqual([2, 1]);
    });
});

describe('dates and names', () => {
    const now = new Date('2026-11-14T03:00:00Z'); // 10:00 in Bangkok
    test('lastLoginText', () => {
        expect(lastLoginText(null, now)).toBe('—');
        expect(lastLoginText('2026-11-14T02:12:00Z', now)).toBe('วันนี้ 09:12');
        expect(lastLoginText('2026-11-13T05:00:00Z', now)).toBe('เมื่อวาน');
        expect(lastLoginText('2026-11-11T05:00:00Z', now)).toBe('3 วันก่อน');
        expect(lastLoginText('2026-09-12T05:00:00Z', now)).toBe('12 ก.ย. 2569');
    });

    test('summariseNames', () => {
        const list = [user({ fullName: 'ก' }), user({ fullName: 'ข' }), user({ fullName: 'ค' })];
        expect(summariseNames(list)).toBe('ก, ข และอีก 1 คน');
        expect(summariseNames(list.slice(0, 1))).toBe('ก');
    });
});

describe('payloads', () => {
    test('updatePayload resends every field (the legacy PUT clears what is missing)', () => {
        expect(updatePayload(user(), { status: 'suspended' })).toEqual({
            username: 'somchai.j',
            email: 'somchai@example.test',
            fullName: 'สมชาย ใจดี',
            phone: '0812345678',
            avatar: '/uploads/a.png',
            status: 'suspended',
            role: 'LEARNER',
            selectedGroups: ['LEARNER'],
        });
        expect(updatePayload(user({ status: 'inactive', role: 'admin' })).status).toBe('suspended');
        expect(updatePayload(user({ role: 'admin' })).role).toBe('ADMIN');
    });

    test('formPayload keeps the avatar on edit and strips phone formatting', () => {
        const values = { ...EMPTY_FORM, username: ' a.b ', email: 'a@b.co', fullName: 'ก ข', phone: '081-234-5678', role: 'instructor', status: 'active', password: 'abc12345' };
        expect(formPayload(values, { mode: 'edit', groups: ['INSTRUCTOR'], original: { avatar: '/x.png' } })).toEqual({
            username: 'a.b',
            email: 'a@b.co',
            fullName: 'ก ข',
            phone: '0812345678',
            avatar: '/x.png',
            role: 'INSTRUCTOR',
            status: 'active',
            selectedGroups: ['INSTRUCTOR'],
        });
        expect(formPayload(values, { mode: 'create' }).password).toBe('abc12345');
    });
});

describe('validation and errors', () => {
    test('validateForm: required, syntax, password policy and match', () => {
        expect(validateForm(EMPTY_FORM, { mode: 'create' })).toMatchObject({
            username: 'กรอกชื่อผู้ใช้',
            email: 'กรอกอีเมล',
            fullName: 'กรอกชื่อ-นามสกุล',
            password: 'กรอกรหัสผ่าน',
            confirmPassword: 'กรอกยืนยันรหัสผ่าน',
        });
        const bad = { ...EMPTY_FORM, username: 'a b', email: 'x@', fullName: 'ก', phone: '12', password: 'abcdefgh', confirmPassword: 'abcdefgx' };
        const errors = validateForm(bad, { mode: 'create' });
        expect(errors.username).toMatch(/A-Z/);
        expect(errors.email).toBe('รูปแบบอีเมลไม่ถูกต้อง');
        expect(errors.phone).toMatch(/8-20/);
        expect(errors.password).toBe('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
        expect(errors.confirmPassword).toBe('รหัสผ่านไม่ตรงกัน');
        // edit mode never asks for a password
        expect(validateForm({ ...EMPTY_FORM, username: 'abc', email: 'a@b.co', fullName: 'ก' }, { mode: 'edit' })).toEqual({});
    });

    test('fieldErrorFrom maps the legacy English messages to fields', () => {
        expect(fieldErrorFrom({ error: { message: 'Username already taken' } })).toEqual({ field: 'username', message: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว' });
        expect(fieldErrorFrom({ error: { message: 'Email already registered' } })).toEqual({ field: 'email', message: 'อีเมลนี้มีบัญชีอยู่แล้ว' });
        expect(fieldErrorFrom({ error: { message: 'บัญชีผู้สอนเดโมถูกล็อก' } })).toBeNull();
    });

    test('errorText: Thai for known codes, otherwise the server message', () => {
        expect(errorText({ error: { code: 'CANNOT_DELETE_SELF', message: 'Cannot delete yourself.' } })).toBe('ลบบัญชีของตัวเองไม่ได้');
        expect(errorText({ error: { code: 'DEMO_PROTECTED', message: 'Demo account is protected.' } })).toBe('บัญชีสาธิตนี้ถูกป้องกันไว้');
        expect(errorText({ error: { code: 'NOT_REOPENABLE', message: 'บัญชีนี้เปิดใช้งานอยู่แล้ว' } })).toBe('บัญชีนี้เปิดใช้งานอยู่แล้ว');
    });
});

describe('CSV preview', () => {
    const preview = {
        rows: [
            { line: 2, status: 'READY', messages: [] },
            { line: 3, status: 'WARNING', messages: [{ code: 'FORMULA', message: 'มีสูตร' }] },
            { line: 4, status: 'ERROR', messages: [{ code: 'INVALID_EMAIL', message: 'อีเมลไม่ถูกต้อง' }] },
        ],
    };
    test('totals count warnings as importable', () => {
        expect(previewTotals(preview)).toEqual({ rows: 3, errors: 1, warnings: 1, valid: 2 });
        expect(previewTotals(null)).toEqual({ rows: 0, errors: 0, warnings: 0, valid: 0 });
    });
    test('filterPreview by tab', () => {
        expect(filterPreview(preview.rows, 'errors').map((r) => r.line)).toEqual([4]);
        expect(filterPreview(preview.rows, 'warnings').map((r) => r.line)).toEqual([3]);
        expect(filterPreview(preview.rows, 'all')).toHaveLength(3);
    });
});

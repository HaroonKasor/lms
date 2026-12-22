// Pure helpers for the user admin pages (no React, unit tested).

import { checkPasswordPolicy } from '@/lib/validation/register';
import { formatThaiDate } from '@/components/ui/format';
import { u } from './strings';

export const PAGE_SIZE = 20;
export const ROLES = ['admin', 'instructor', 'learner'];
export const STATUSES = ['active', 'suspended', 'pending', 'closed', 'trash'];
export const ROLE_CODE = { admin: 'ADMIN', instructor: 'INSTRUCTOR', learner: 'LEARNER' };
export const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PURGED_RE = /^purged-\d+$/;

/** API status → one of active | suspended | pending | closed. */
export function statusOf(user) {
    const raw = String(user?.status || '').toLowerCase();
    if (raw === 'active') return 'active';
    if (raw === 'pending') return 'pending';
    if (raw === 'closed') return 'closed';
    return 'suspended'; // suspended, inactive, anything unknown
}

export const roleOf = (user) => (ROLES.includes(String(user?.role || '').toLowerCase()) ? String(user.role).toLowerCase() : 'learner');

/**
 * GET /api/users lists every account, trashed and purged ones included and
 * without `deletedAt`. Drop the purged placeholders and the ids the trash
 * endpoint returns, so the main list shows live accounts only.
 */
export function liveUsers(users, trashIds = new Set()) {
    return (Array.isArray(users) ? users : []).filter(
        (user) => user && user.id != null && !trashIds.has(Number(user.id)) && !PURGED_RE.test(String(user.username || '')),
    );
}

export const DEFAULT_QUERY = { q: '', role: '', group: '', status: '', page: 1, sort: null };

/** URL → list query; unknown values fall back to "all". */
export function parseQuery(params) {
    const get = (key) => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) || '';
    const role = ROLES.includes(get('role')) ? get('role') : '';
    const status = STATUSES.includes(get('status')) ? get('status') : '';
    const group = /^[A-Z0-9_-]{1,60}$/.test(get('group')) ? get('group') : '';
    const page = Math.max(1, Math.min(10_000, Number.parseInt(get('page'), 10) || 1));
    const q = String(get('q')).slice(0, 100);
    const sortMatch = /^(name|lastLogin)-(asc|desc)$/.exec(get('sort'));
    const sort = sortMatch ? { key: sortMatch[1], direction: sortMatch[2] } : null;
    return { q, role, group, status, page, sort };
}

export function queryToSearch(query) {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.role) params.set('role', query.role);
    if (query.group) params.set('group', query.group);
    if (query.status) params.set('status', query.status);
    if (query.sort) params.set('sort', `${query.sort.key}-${query.sort.direction}`);
    if (query.page > 1) params.set('page', String(query.page));
    const text = params.toString();
    return text ? `?${text}` : '';
}

export const isFiltered = (query) => Boolean(query.q || query.role || query.group || (query.status && query.status !== 'trash'));

const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
const timeOf = (value) => {
    const t = value ? new Date(value).getTime() : Number.NaN;
    return Number.isNaN(t) ? 0 : t;
};
export const displayName = (user) => String(user?.fullName || user?.name || user?.username || '').trim();

function matches(user, q) {
    if (!q) return true;
    const hay = [user.fullName, user.username, user.email, user.phone].filter(Boolean).join(' ').toLocaleLowerCase('th');
    return hay.includes(q);
}

/** Filter + sort (A→ก by name by default). Paging is separate so the count is the filtered total. */
export function filterUsers(users, query) {
    const q = query.q.trim().toLocaleLowerCase('th');
    let list = (users || []).filter((user) => {
        if (!matches(user, q)) return false;
        if (query.role && roleOf(user) !== query.role) return false;
        if (query.group && !(user.groups || []).includes(query.group)) return false;
        if (query.status && query.status !== 'trash' && statusOf(user) !== query.status) return false;
        return true;
    });
    const sort = query.sort || { key: 'name', direction: 'asc' };
    const dir = sort.direction === 'desc' ? -1 : 1;
    if (sort.key === 'lastLogin') list = [...list].sort((a, b) => (timeOf(a.updatedAt) - timeOf(b.updatedAt)) * dir);
    else list = [...list].sort((a, b) => collator.compare(displayName(a), displayName(b)) * dir);
    return list;
}

/** Trash rows are searched by name / email only; newest deletion first (API order). */
export function filterTrash(items, query) {
    const q = query.q.trim().toLocaleLowerCase('th');
    return (items || []).filter((item) => {
        if (q && ![item.name, item.email].filter(Boolean).join(' ').toLocaleLowerCase('th').includes(q)) return false;
        if (query.role && String(item.role || '').toLowerCase() !== query.role) return false;
        return true;
    });
}

export function pageOf(list, page, size = PAGE_SIZE) {
    const count = Math.max(1, Math.ceil(list.length / size));
    const current = Math.min(Math.max(1, page), count);
    return { page: current, rows: list.slice((current - 1) * size, current * size) };
}

const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' });

/** Last sign-in as Figma writes it: "วันนี้ 09:12" · "เมื่อวาน" · "3 วันก่อน" · "12 ก.ย. 2569" · "—". */
export function lastLoginText(value, now = new Date()) {
    const at = value ? new Date(value) : null;
    if (!at || Number.isNaN(at.getTime())) return u.never;
    const days = Math.round((Date.parse(DAY.format(now)) - Date.parse(DAY.format(at))) / 86_400_000);
    if (days <= 0) return u.today(TIME.format(at));
    if (days === 1) return u.yesterday;
    if (days < 7) return u.daysAgo(days);
    return formatThaiDate(at);
}

/** "สมชาย ใจดี, วิภา รักษ์งาน และอีก 1 คน" for confirm dialogs. */
export function summariseNames(users, limit = 2) {
    const names = users.slice(0, limit).map(displayName);
    return u.andMore(names.join(', '), users.length - names.length);
}

/**
 * Full PUT /api/users body from a list row. The legacy PUT rewrites every
 * field it is given and clears avatar / phone when they are missing, so a
 * status change must resend the rest unchanged.
 */
export function updatePayload(user, overrides = {}) {
    return {
        username: user.username,
        email: user.email,
        fullName: user.fullName || user.username,
        phone: user.phone || '',
        avatar: user.avatar || '',
        status: statusOf(user) === 'suspended' ? 'suspended' : String(user.status || 'active').toLowerCase(),
        role: ROLE_CODE[roleOf(user)],
        selectedGroups: Array.isArray(user.groups) ? user.groups : [],
        ...overrides,
    };
}

/** Bulk suspend / activate apply to these; the rest are listed as skipped. */
export const canSuspend = (user) => statusOf(user) === 'active' || statusOf(user) === 'pending';
export const canActivate = (user) => statusOf(user) === 'suspended';

// ── Form ────────────────────────────────────────────────────────────────

export const EMPTY_FORM = {
    username: '',
    email: '',
    fullName: '',
    phone: '',
    role: 'learner',
    status: 'active',
    password: '',
    confirmPassword: '',
};

export function formFromUser(user) {
    return {
        ...EMPTY_FORM,
        username: user.username || '',
        email: user.email || '',
        fullName: user.fullName || '',
        phone: user.phone || '',
        role: roleOf(user),
        status: ['active', 'pending'].includes(statusOf(user)) ? statusOf(user) : 'suspended',
    };
}

/** Field errors before sending (the server checks again). */
export function validateForm(values, { mode }) {
    const errors = {};
    const username = values.username.trim();
    const email = values.email.trim();
    const fullName = values.fullName.trim();
    const phone = values.phone.replace(/\D/g, '');
    if (!username) errors.username = u.errRequired(u.username);
    else if (!USERNAME_RE.test(username)) errors.username = u.errUsername;
    if (!email) errors.email = u.errRequired(u.email);
    else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = u.errEmail;
    if (!fullName) errors.fullName = u.errRequired(u.fullName);
    else if (fullName.length > 200) errors.fullName = u.errFullName;
    if (values.phone.trim() && !/^\d{8,20}$/.test(phone)) errors.phone = u.errPhone;
    if (mode === 'create') {
        const policy = checkPasswordPolicy(values.password, 'password');
        if (policy) errors.password = policy.message;
        if (!values.confirmPassword) errors.confirmPassword = u.errRequired(u.confirmPassword);
        else if (values.confirmPassword !== values.password) errors.confirmPassword = u.errPasswordMatch;
    }
    return errors;
}

/**
 * POST / PUT body. `original` (edit) carries the avatar, which the legacy PUT
 * would otherwise clear.
 */
export function formPayload(values, { mode, groups = [], original = null }) {
    const body = {
        username: values.username.trim(),
        email: values.email.trim(),
        fullName: values.fullName.trim(),
        phone: values.phone.replace(/\D/g, ''),
        avatar: original?.avatar || '',
        role: ROLE_CODE[values.role] || 'LEARNER',
        status: ['active', 'suspended', 'pending'].includes(values.status) ? values.status : 'active',
        selectedGroups: groups,
    };
    if (mode === 'create') body.password = values.password;
    return body;
}

/**
 * The legacy /api/users answers in English; map what we know to the field it
 * belongs to. Anything else (e.g. the Thai demo-lock message) is shown as is.
 */
export function fieldErrorFrom(result) {
    const message = String(result?.error?.message || '');
    if (/username already taken/i.test(message)) return { field: 'username', message: u.errUsernameTaken };
    if (/email already registered/i.test(message)) return { field: 'email', message: u.errEmailTaken };
    if (/already exists/i.test(message)) return { field: 'username', message: u.errTaken };
    if (/phone number/i.test(message)) return { field: 'phone', message: u.errPhone };
    if (/password must be/i.test(message)) return { field: 'password', message: u.errPassword };
    return null;
}

/** Message for a failed call: our Thai text for known English-coded errors, else the server's own. */
export function errorText(result, fallback = u.saveFailed) {
    const code = result?.error?.code;
    if (code && u.codes[code]) return u.codes[code];
    return result?.error?.message || fallback;
}

// ── CSV import ──────────────────────────────────────────────────────────

export function previewTotals(preview) {
    const rows = Array.isArray(preview?.rows) ? preview.rows : [];
    const errors = rows.filter((row) => row.status === 'ERROR').length;
    const warnings = rows.filter((row) => row.status === 'WARNING').length;
    return { rows: rows.length, errors, warnings, valid: rows.length - errors };
}

export function filterPreview(rows, tab) {
    const list = Array.isArray(rows) ? rows : [];
    if (tab === 'errors') return list.filter((row) => row.status === 'ERROR');
    if (tab === 'warnings') return list.filter((row) => row.status === 'WARNING');
    return list;
}

/** First message of a row ("" when it has none). */
export const rowMessage = (row) => (Array.isArray(row?.messages) && row.messages[0]?.message ? String(row.messages[0].message) : '');

// Pure helpers for the group admin pages (no React, unit tested).

import { displayName, statusOf } from '@/components/admin/users/rows';
import { g } from './strings';

export const ID_RE = /^\d{1,16}$/;

/** Members of a group = live users whose `groups` hold its code. */
export function membersOf(users, code) {
    return (users || []).filter((user) => (user.groups || []).includes(code));
}

/** The list rows with member counts taken from the same user list the members tab uses. */
export function withCounts(groups, users) {
    return (groups || []).map((group) => ({ ...group, members: membersOf(users, group.code).length }));
}

const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

export function filterGroups(groups, q) {
    const text = String(q || '').trim().toLocaleLowerCase('th');
    const list = text
        ? (groups || []).filter((group) => [group.name, group.code, group.description].filter(Boolean).join(' ').toLocaleLowerCase('th').includes(text))
        : groups || [];
    return [...list].sort((a, b) => collator.compare(a.name || '', b.name || ''));
}

/**
 * The list filters (Figma R1.1): text over name / code / description, status
 * (active / inactive) and permissions (with / without grants, from `permOf`).
 * Sorted by name like filterGroups.
 */
export function filterGroupRows(groups, { q = '', status = '', perm = '' } = {}, permOf = () => null) {
    let list = filterGroups(groups, q);
    if (status === 'active') list = list.filter((group) => group.isActive !== false);
    else if (status === 'inactive') list = list.filter((group) => group.isActive === false);
    if (perm === 'with' || perm === 'without') {
        list = list.filter((group) => {
            const info = permOf(group);
            const has = Boolean(info?.ok && (info.locked || info.count > 0));
            return perm === 'with' ? has : !has;
        });
    }
    return list;
}

export function filterMembers(users, q) {
    const text = String(q || '').trim().toLocaleLowerCase('th');
    const list = text
        ? users.filter((user) => [user.fullName, user.username, user.email].filter(Boolean).join(' ').toLocaleLowerCase('th').includes(text))
        : users;
    return [...list].sort((a, b) => collator.compare(displayName(a), displayName(b)));
}

/**
 * Who may be added: live users outside the group, not closed (a PUT would
 * silently reopen them), and never the signed-in admin (no self-demotion).
 */
export function candidatesFor(users, code, selfId) {
    return (users || []).filter(
        (user) => !(user.groups || []).includes(code) && statusOf(user) !== 'closed' && Number(user.id) !== Number(selfId),
    );
}

export function validateGroup(values) {
    const errors = {};
    const name = values.name.trim();
    const description = values.description.trim();
    if (!name) errors.name = g.nameRequired;
    else if (name.length > 120) errors.name = g.nameTooLong;
    if (!description) errors.description = g.descriptionRequired;
    else if (description.length > 500) errors.description = g.descriptionTooLong;
    return errors;
}

/** Case-insensitive duplicate name among the other groups (the API does not check). */
export function nameTaken(groups, id, name) {
    const wanted = String(name || '').trim().toLocaleLowerCase('th');
    return (groups || []).some((group) => String(group.id) !== String(id) && String(group.name || '').trim().toLocaleLowerCase('th') === wanted);
}

export function summariseNames(users, limit = 2) {
    const names = users.slice(0, limit).map(displayName);
    return g.andMore(names.join(', '), users.length - names.length);
}

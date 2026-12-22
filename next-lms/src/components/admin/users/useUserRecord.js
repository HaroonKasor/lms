'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { listAllTrash, listGroups, listUsers } from './api';

/**
 * One user for the detail / edit pages. There is no GET-by-id endpoint, so
 * this reads GET /api/users (admin only) and picks the id; the trash list
 * tells a trashed account apart, because /api/users does not return deletedAt.
 *
 * state.status: loading | ready | notFound | trashed | error
 */
export default function useUserRecord(userId, check) {
    const [state, setState] = useState({ status: 'loading', user: null, groups: [], error: null });
    const seq = useRef(0);

    const fetchOne = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([listUsers(), listAllTrash(), listGroups()]).then(([users, trash, groups]) => {
            if (mine !== seq.current) return;
            const groupList = groups.ok && Array.isArray(groups.data) ? groups.data : [];
            if (check?.(users) || check?.(trash)) {
                setState({ status: 'error', user: null, groups: groupList, error: null });
                return;
            }
            if (!users.ok || !Array.isArray(users.data) || !trash.ok) {
                const failed = users.ok ? trash : users;
                setState({ status: 'error', user: null, groups: groupList, error: failed.error?.message || null });
                return;
            }
            const user = users.data.find((row) => String(row.id) === String(userId)) || null;
            const trashed = (trash.data.items || []).some((item) => String(item.id) === String(userId));
            if (!user || /^purged-\d+$/.test(String(user.username || ''))) setState({ status: 'notFound', user: null, groups: groupList, error: null });
            else setState({ status: trashed ? 'trashed' : 'ready', user, groups: groupList, error: null });
        });
    }, [userId, check]);

    const reload = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchOne();
    }, [fetchOne]);

    useEffect(() => {
        fetchOne();
    }, [fetchOne]);

    return { ...state, reload };
}

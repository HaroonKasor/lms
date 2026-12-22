'use client';

import { useCallback, useRef, useState } from 'react';
import { listNotes } from './notesApi';

/**
 * Notes of one course, kept above the tab panel so switching tabs does not
 * refetch. `ensure()` loads page 1 the first time the notes tab opens.
 * status: 'idle' | 'loading' | 'ready' | 'error'
 */
export default function useNotes(courseId) {
    const [state, setState] = useState({ status: 'idle', items: [], page: 0, total: 0, error: null, loadingMore: false });
    const requested = useRef(false);

    const load = useCallback(async (page = 1) => {
        setState((prev) => (page === 1 ? { ...prev, status: 'loading', error: null } : { ...prev, loadingMore: true }));
        const result = await listNotes(courseId, { page });
        if (!result.ok) {
            setState((prev) => (page === 1
                ? { ...prev, status: 'error', error: result.error?.message || null, loadingMore: false }
                : { ...prev, loadingMore: false, error: result.error?.message || null }));
            return result;
        }
        const rows = Array.isArray(result.data?.items) ? result.data.items : [];
        const total = Number(result.data?.total) || 0;
        setState((prev) => {
            const merged = page === 1 ? rows : [...prev.items, ...rows.filter((row) => !prev.items.some((item) => item.id === row.id))];
            return { status: 'ready', items: merged, page, total: Math.max(total, merged.length), error: null, loadingMore: false };
        });
        return result;
    }, [courseId]);

    const ensure = useCallback(() => {
        if (requested.current) return;
        requested.current = true;
        load(1);
    }, [load]);

    const added = useCallback((note) => {
        setState((prev) => ({ ...prev, status: 'ready', items: [note, ...prev.items.filter((item) => item.id !== note.id)], total: prev.total + 1 }));
    }, []);

    const replaced = useCallback((note) => {
        setState((prev) => ({ ...prev, items: [note, ...prev.items.filter((item) => item.id !== note.id)] }));
    }, []);

    const removed = useCallback((id) => {
        setState((prev) => ({ ...prev, items: prev.items.filter((item) => item.id !== id), total: Math.max(0, prev.total - 1) }));
    }, []);

    return { ...state, load, ensure, added, replaced, removed };
}

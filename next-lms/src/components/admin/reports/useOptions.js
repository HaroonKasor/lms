'use client';

import { useEffect, useState } from 'react';
import { getCourses, getGroups, getUsers } from './api';

/**
 * Filter options from real data: courses (the API scopes them for
 * instructors) and, for admins, groups. Failures leave the list empty; the
 * filter still offers "ทั้งหมด".
 */
export function useFilterOptions({ admin }) {
    const [courses, setCourses] = useState([]);
    const [groups, setGroups] = useState([]);
    useEffect(() => {
        let live = true;
        getCourses().then((result) => {
            if (live && result.ok && Array.isArray(result.data?.courses)) setCourses(result.data.courses.map((c) => ({ value: String(c.id), label: c.title })));
        });
        if (admin) {
            getGroups().then((result) => {
                if (live && result.ok && Array.isArray(result.data)) setGroups(result.data.map((g) => ({ value: String(g.id), label: g.name })));
            });
        }
        return () => {
            live = false;
        };
    }, [admin]);
    return { courses, groups };
}

/**
 * Learner id → display name for admins (GET /api/users is admin-only). The
 * attempt and xAPI reports return ids only (no e-mail, by design); only the
 * name is kept here. Instructors see the id.
 */
export function useLearnerNames({ admin }) {
    const [names, setNames] = useState(() => new Map());
    useEffect(() => {
        if (!admin) return undefined;
        let live = true;
        getUsers().then((result) => {
            if (live && result.ok && Array.isArray(result.data)) setNames(new Map(result.data.map((u) => [Number(u.id), u.fullName || u.username])));
        });
        return () => {
            live = false;
        };
    }, [admin]);
    return names;
}

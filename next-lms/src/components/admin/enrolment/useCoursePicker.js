'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/client/apiFetch';
import { listRounds } from '@/components/admin/rounds/api';

/**
 * Courses the signed-in staff member manages (admins: all; instructors: own,
 * filtered by the API) plus the rounds of the chosen course.
 */
export function useCoursePicker(initialCourse = '', { autoSelect = true } = {}) {
    const [courses, setCourses] = useState({ status: 'loading', data: [], categories: [] });
    const [courseId, setCourseId] = useState(initialCourse);
    const [rounds, setRounds] = useState({ status: 'idle', data: [] });

    useEffect(() => {
        let cancelled = false;
        Promise.all([apiFetch('/api/admin/courses'), apiFetch('/api/categories')]).then(([list, cats]) => {
            if (cancelled) return;
            const data = list.ok ? list.data?.courses || [] : [];
            setCourses({ status: list.ok ? 'ready' : 'error', data, categories: cats.ok && Array.isArray(cats.data) ? cats.data : [] });
            // Enrolment screens ask for the course explicitly (product flow, feature map #2).
            if (autoSelect) setCourseId((prev) => prev || (data[0] ? String(data[0].id) : ''));
        });
        return () => {
            cancelled = true;
        };
        // autoSelect is fixed for the life of the screen.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const applyRounds = useCallback((res) => setRounds({ status: res.ok ? 'ready' : 'error', data: res.ok ? res.data?.rounds || [] : [] }), []);
    useEffect(() => {
        if (!courseId) return undefined;
        let cancelled = false;
        listRounds(courseId).then((res) => {
            if (!cancelled) applyRounds(res);
        });
        return () => {
            cancelled = true;
        };
    }, [courseId, applyRounds]);

    const course = courses.data.find((c) => String(c.id) === String(courseId)) || null;
    // No course chosen → no rounds (derived, so a cleared course never shows stale rounds).
    return { courses, courseId, setCourseId, course, rounds: courseId ? rounds : IDLE };
}

const IDLE = { status: 'idle', data: [] };
export const roundLabel = (round) => (round ? `${round.code} · ${round.name}` : '');

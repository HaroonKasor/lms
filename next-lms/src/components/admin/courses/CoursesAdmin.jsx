'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import AdminShell from '@/components/shells/AdminShell';
import { Skeleton } from '@/components/ui';
import { ROUTES, listInstructorOptions } from './api';
import { c } from './strings';
import CourseListView from './CourseListView';
import CourseWizard from './wizard/CourseWizard';

/**
 * /admin-dashboard/learn/course — one URL, two full pages (ui-design-rules §1):
 * the list, or the create / edit wizard switched by a search param
 * (?new=1 · ?edit=<id>&step=1|2), so the browser's Back button works.
 */
/** Instructor picker options from GET /api/admin/courses/instructor-options (ids and display names only). */
function useInstructorOptions(enabled) {
    const [state, setState] = useState({ status: 'loading', options: [] });
    useEffect(() => {
        if (!enabled) return undefined;
        const controller = new AbortController();
        listInstructorOptions(controller.signal).then((res) => {
            if (controller.signal.aborted) return;
            const items = res.ok && Array.isArray(res.data?.items) ? res.data.items : [];
            setState({
                status: res.ok ? 'ready' : 'error',
                options: items.map((item) => ({ value: String(item.id), label: item.displayName || `#${item.id}` })).sort((a, b) => a.label.localeCompare(b.label, 'th')),
            });
        });
        return () => controller.abort();
    }, [enabled]);
    return state;
}

export default function CoursesAdmin({ user }) {
    const params = useSearchParams();
    // The course a "create" session just saved as its first draft: the URL
    // moves from ?new=1 to ?edit=<id>, and the wizard must keep its state.
    const [createdId, setCreatedId] = useState(null);
    const editId = params.get('edit');
    const isNew = params.get('new') === '1';
    const step = params.get('step') === '2' ? 2 : 1;
    const validEdit = editId && /^\d{1,12}$/.test(editId);
    const instructors = useInstructorOptions(Boolean(isNew || validEdit));

    if (isNew || validEdit) {
        // The wizard seeds the author as first instructor on mount, so it waits for the list.
        if (instructors.status === 'loading') {
            return (
                <AdminShell user={user} activeHref={ROUTES.list} title={isNew ? c.createTitle : c.editTitle}>
                    <div aria-busy="true" className="flex flex-col gap-5">
                        <Skeleton height={72} className="w-full" rounded="rounded-card" />
                        <Skeleton height={420} className="w-full" rounded="rounded-card" />
                    </div>
                </AdminShell>
            );
        }
        const key = isNew || (createdId && editId === createdId) ? 'wizard-new' : `wizard-${editId}`;
        return (
            <CourseWizard
                key={key}
                user={user}
                editId={isNew ? null : editId}
                step={step}
                onCreated={(id) => setCreatedId(String(id))}
                instructorOptions={instructors.options}
                instructorOptionsOk={instructors.status === 'ready'}
            />
        );
    }
    return <CourseListView user={user} params={params} />;
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, ErrorState, buttonClasses } from '@/components/ui';
import CourseHeader from './CourseHeader';
import RoundForm from './RoundForm';
import RoundLearners from './RoundLearners';
import RoundListView from './RoundListView';
import { ROUND_ROUTES, getCourse } from './api';
import { r } from './strings';

const ID = /^\d{1,12}$/;

/**
 * /admin-dashboard/learn/course/[id]/rounds — one URL, full pages switched by
 * search params (ui-design-rules §1): the round list, ?new=1, ?edit=<roundId>,
 * ?learners=<roundId>. The course loads once here; access is the API's
 * (instructors only reach courses they created).
 */
export default function RoundsAdmin({ user, courseId }) {
    const params = useSearchParams();
    const [state, setState] = useState({ status: 'loading', course: null, error: null });

    const apply = useCallback((res) => {
        if (res.ok && res.data?.course) setState({ status: 'ready', course: res.data.course, error: null });
        else setState({ status: 'error', course: null, error: res.error });
    }, []);
    const fetchCourse = useCallback(() => getCourse(courseId).then(apply), [courseId, apply]);
    const reload = useCallback(() => {
        setState({ status: 'loading', course: null, error: null });
        fetchCourse();
    }, [fetchCourse]);
    useEffect(() => {
        fetchCourse();
    }, [fetchCourse]);

    const editId = params.get('edit');
    const learnersId = params.get('learners');
    const isNew = params.get('new') === '1';
    const listHref = ROUND_ROUTES.list(courseId);

    if (state.status !== 'ready') {
        const code = state.error?.code;
        const final = code === 'COURSE_NOT_FOUND' || code === 'COURSE_FORBIDDEN';
        return (
            <AdminShell user={user} activeHref={ROUND_ROUTES.courses} title={r.pageTitle} breadcrumb={<Breadcrumb items={[{ label: r.breadcrumbCourses, href: ROUND_ROUTES.courses }]} />}>
                {state.status === 'loading' ? (
                    <CourseHeader loading />
                ) : (
                    <div className="rounded-card border border-line bg-surface">
                        <ErrorState
                            title={r.courseLoadError}
                            message={code === 'COURSE_FORBIDDEN' ? r.courseForbidden : state.error?.message}
                            onRetry={final ? undefined : reload}
                        />
                        {final ? (
                            <div className="flex justify-center pb-8">
                                <Link href={ROUND_ROUTES.courses} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                    {r.breadcrumbCourses}
                                </Link>
                            </div>
                        ) : null}
                    </div>
                )}
            </AdminShell>
        );
    }

    const course = state.course;
    if (learnersId && ID.test(learnersId)) {
        return <RoundLearners key={`l-${learnersId}`} user={user} course={course} roundId={learnersId} listHref={listHref} />;
    }
    if (isNew || (editId && ID.test(editId))) {
        return <RoundForm key={isNew ? 'new' : `e-${editId}`} user={user} course={course} roundId={isNew ? null : editId} listHref={listHref} />;
    }
    return <RoundListView user={user} course={course} />;
}

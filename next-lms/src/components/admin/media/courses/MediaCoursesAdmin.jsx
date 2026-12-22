'use client';

import { useSearchParams } from 'next/navigation';
import MediaCourseForm from './MediaCourseForm';
import MediaCourseList from './MediaCourseList';

const ID = /^\d{1,12}$/;

/** /admin-dashboard/media/courses — the list, ?new=1 and ?edit=<id> (full pages). */
export default function MediaCoursesAdmin({ user }) {
    const params = useSearchParams();
    const editId = params.get('edit');
    if (params.get('new') === '1') return <MediaCourseForm key="new" user={user} courseId={null} />;
    if (editId && ID.test(editId)) return <MediaCourseForm key={`e-${editId}`} user={user} courseId={editId} />;
    return <MediaCourseList user={user} />;
}

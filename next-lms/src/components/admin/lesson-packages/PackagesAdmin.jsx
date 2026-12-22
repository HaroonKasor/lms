'use client';

import { useSearchParams } from 'next/navigation';
import PackageCreate from './PackageCreate';
import PackageEditor from './PackageEditor';
import PackageList from './PackageList';

const ID = /^\d{1,12}$/;

/**
 * /admin-dashboard/builder — "สร้างบทเรียน": one URL, full pages switched by a
 * search param (?new=1 · ?edit=<id>), so the browser's Back button works.
 */
export default function PackagesAdmin({ user }) {
    const params = useSearchParams();
    const edit = params.get('edit');
    if (params.get('new') === '1') return <PackageCreate key="new" user={user} />;
    if (edit && ID.test(edit)) return <PackageEditor key={`edit-${edit}`} user={user} editId={edit} />;
    return <PackageList user={user} />;
}

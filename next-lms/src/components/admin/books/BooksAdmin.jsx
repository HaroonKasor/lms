'use client';

import { useSearchParams } from 'next/navigation';
import BookEditor from './BookEditor';
import BookList from './BookList';
import { isId } from './model';

/**
 * /admin-dashboard/e-publication — one URL, full pages switched by a search
 * param (?new=1 · ?edit=<id>), so the browser's Back button works.
 */
export default function BooksAdmin({ user }) {
    const params = useSearchParams();
    const edit = params.get('edit');
    if (params.get('new') === '1') return <BookEditor key="new" user={user} editId={null} />;
    if (edit && isId(edit)) return <BookEditor key={`edit-${edit}`} user={user} editId={edit} />;
    return <BookList user={user} />;
}

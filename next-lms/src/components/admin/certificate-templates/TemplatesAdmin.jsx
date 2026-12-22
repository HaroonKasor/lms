'use client';

import { useSearchParams } from 'next/navigation';
import TemplateEditor from './TemplateEditor';
import TemplateList from './TemplateList';

const ID = /^\d{1,12}$/;

/** /admin-dashboard/learn/certificate-template — the list, or ?new=1 / ?edit=<id> (full pages; Back works). */
export default function TemplatesAdmin({ user }) {
    const params = useSearchParams();
    const edit = params.get('edit');
    if (params.get('new') === '1') return <TemplateEditor key="new" user={user} editId={null} />;
    if (edit && ID.test(edit)) return <TemplateEditor key={`edit-${edit}`} user={user} editId={edit} />;
    return <TemplateList user={user} />;
}

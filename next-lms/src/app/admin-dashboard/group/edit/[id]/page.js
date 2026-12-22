import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import GroupForm from '@/components/admin/groups/GroupForm';
import { ID_RE } from '@/components/admin/groups/rows';
import { g } from '@/components/admin/groups/strings';

// RBAC: edit a group and its permissions (Figma R2.1–R2.7). The matrix is for
// the main admin only; the page itself follows the groups page guard.
export const metadata = { title: g.metaTitle, robots: { index: false, follow: false } };

export default async function GroupEditPage({ params }) {
    const { id } = await params;
    const { user, allowed } = await requireAdminPage('/admin-dashboard/group');
    if (!allowed) return <ForbiddenPage user={user} />;
    if (!ID_RE.test(String(id))) notFound();
    return <GroupForm user={user} mode="edit" groupId={String(id)} />;
}

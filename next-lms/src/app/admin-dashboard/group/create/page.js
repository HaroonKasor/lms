import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import GroupForm from '@/components/admin/groups/GroupForm';
import { g } from '@/components/admin/groups/strings';

// RBAC: create a group with its permissions (Figma R2.1 608:69262, full page per ui rules §1).
export const metadata = { title: g.metaTitle, robots: { index: false, follow: false } };

export default async function GroupCreatePage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/group');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <GroupForm user={user} mode="create" />;
}

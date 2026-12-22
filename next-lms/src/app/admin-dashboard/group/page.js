import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import GroupListView from '@/components/admin/groups/GroupListView';
import { g } from '@/components/admin/groups/strings';

// Phase 4e: groups (Figma G1 307:17381). Groups are the system role groups.
export const metadata = { title: g.metaTitle, robots: { index: false, follow: false } };

export default async function AdminGroupsPage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/group');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <GroupListView user={user} />;
}

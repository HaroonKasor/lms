import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import GroupDetail from '@/components/admin/groups/GroupDetail';
import { ID_RE } from '@/components/admin/groups/rows';
import { g } from '@/components/admin/groups/strings';

// Phase 4e: group members (Figma G3 308:18538, add G3b 308:19005).
export const metadata = { title: g.metaTitle, robots: { index: false, follow: false } };

export default async function AdminGroupDetailPage({ params }) {
    const { id } = await params;
    const { user, allowed } = await requireAdminPage('/admin-dashboard/group');
    if (!allowed) return <ForbiddenPage user={user} />;
    if (!ID_RE.test(String(id))) notFound();
    return <GroupDetail user={user} groupId={String(id)} />;
}

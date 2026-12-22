import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import ImportView from '@/components/admin/users/ImportView';
import { u } from '@/components/admin/users/strings';

// Phase 4e: CSV import, 4 steps (Figma U4a–U4d 304:15014 → 304:16062).
export const metadata = { title: `${u.importTitle} · หลังบ้าน GoSkillUp`, robots: { index: false, follow: false } };

export default async function AdminImportUsersPage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/manage-user/import');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <ImportView user={user} />;
}

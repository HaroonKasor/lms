import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import UserForm from '@/components/admin/users/UserForm';
import { u } from '@/components/admin/users/strings';

// Phase 4e: add user, full page (Figma U2 300:14196).
export const metadata = { title: `${u.createTitle} · หลังบ้าน GoSkillUp`, robots: { index: false, follow: false } };

export default async function AdminCreateUserPage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/manage-user/create');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <UserForm user={user} mode="create" />;
}

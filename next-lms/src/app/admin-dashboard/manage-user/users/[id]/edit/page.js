import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import UserForm from '@/components/admin/users/UserForm';
import { u } from '@/components/admin/users/strings';

// Phase 4e: edit user, full page (Figma U3b 300:14858).
export const metadata = { title: u.metaTitle, robots: { index: false, follow: false } };

export default async function AdminEditUserPage({ params }) {
    const { id } = await params;
    const { user, allowed } = await requireAdminPage('/admin-dashboard/manage-user/users');
    if (!allowed) return <ForbiddenPage user={user} />;
    if (!/^\d{1,15}$/.test(String(id))) notFound();
    return <UserForm user={user} mode="edit" userId={String(id)} />;
}

import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import UserDetail from '@/components/admin/users/UserDetail';
import { u } from '@/components/admin/users/strings';

// Phase 4e: user detail (Figma U3 301:14791).
export const metadata = { title: u.metaTitle, robots: { index: false, follow: false } };

export default async function AdminUserDetailPage({ params }) {
    const { id } = await params;
    const { user, allowed } = await requireAdminPage('/admin-dashboard/manage-user/users');
    if (!allowed) return <ForbiddenPage user={user} />;
    if (!/^\d{1,15}$/.test(String(id))) notFound();
    return <UserDetail user={user} userId={String(id)} />;
}

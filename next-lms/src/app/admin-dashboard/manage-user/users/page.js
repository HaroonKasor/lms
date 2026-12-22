import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import UserListView from '@/components/admin/users/UserListView';
import { u } from '@/components/admin/users/strings';

// Phase 4e: users list + 30-day trash (Figma 395:37762 / 395:37811, v2 530:61102).
export const metadata = { title: u.metaTitle, robots: { index: false, follow: false } };

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function AdminUsersPage({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/manage-user/users');
    if (!allowed) return <ForbiddenPage user={user} />;
    const raw = (await searchParams) || {};
    const params = Object.fromEntries(['q', 'role', 'group', 'status', 'page', 'sort'].map((key) => [key, String(first(raw[key]) ?? '')]));
    return <UserListView user={user} params={params} />;
}

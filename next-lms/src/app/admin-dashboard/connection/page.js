import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import Connections from '@/components/admin/reports/Connections';
import { r } from '@/components/admin/reports/strings';

// Phase 5 G1 การเชื่อมต่อ (Figma 335:27105); reads /api/admin/health. Admin only.
export const metadata = { title: r.metaTitle(r.connTitle), robots: { index: false, follow: false } };

export default async function Page() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/connection');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <Connections user={user} />;
}

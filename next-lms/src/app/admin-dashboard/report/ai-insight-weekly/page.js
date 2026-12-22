import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import { AiWeekly } from '@/components/admin/reports/AiReports';
import { r } from '@/components/admin/reports/strings';

// Phase 5 D1 สรุป AI รายสัปดาห์ (Figma 333:25316). Admin only.
export const metadata = { title: r.metaTitle(r.weeklyTitle), robots: { index: false, follow: false } };

export default async function Page() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/ai-insight-weekly');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <AiWeekly user={user} />;
}

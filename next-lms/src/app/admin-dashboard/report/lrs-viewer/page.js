import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import LrsReport from '@/components/admin/reports/LrsReport';
import { parseReportQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 R5.1 ข้อมูล xAPI (Figma 321:21109). Admin only.
export const metadata = { title: r.metaTitle(r.lrsTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/lrs-viewer');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <LrsReport user={user} initial={parseReportQuery((await searchParams) || {})} />;
}

import { requireStaff } from '@/components/admin/common/requireStaff';
import CertificatesReport from '@/components/admin/reports/CertificatesReport';
import { parseReportQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 R4.1 ใบประกาศ (Figma 320:20430). Admins and instructors (the API scopes rows).
export const metadata = { title: r.metaTitle(r.certTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const user = await requireStaff('/admin-dashboard/report/certificate-report');
    return <CertificatesReport user={user} initial={parseReportQuery((await searchParams) || {})} />;
}

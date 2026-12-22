import { requireStaff } from '@/components/admin/common/requireStaff';
import LearnerStatusReport from '@/components/admin/reports/LearnerStatusReport';
import { parseReportQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 R1.1 (Figma 317:19085). Admins and instructors (the API scopes rows).
export const metadata = { title: r.metaTitle(r.learnerTitle), robots: { index: false, follow: false } };

export default async function LearnerStatusReportPage({ searchParams }) {
    const user = await requireStaff('/admin-dashboard/report/learner-status');
    return <LearnerStatusReport user={user} initial={parseReportQuery((await searchParams) || {})} />;
}

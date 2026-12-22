import { requireStaff } from '@/components/admin/common/requireStaff';
import AttemptsReport from '@/components/admin/reports/AttemptsReport';
import { parseReportQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 R3.1 ประวัติการทำแบบทดสอบ (Figma 319:20248). Admins and instructors (the API scopes rows).
export const metadata = { title: r.metaTitle(r.historyTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const user = await requireStaff('/admin-dashboard/report/attempt-report');
    return <AttemptsReport user={user} name="attempt-history" initial={parseReportQuery((await searchParams) || {})} />;
}

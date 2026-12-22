import { requireStaff } from '@/components/admin/common/requireStaff';
import AttemptsReport from '@/components/admin/reports/AttemptsReport';
import { parseReportQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 R2.1 คะแนนสอบ (Figma 319:19551). Admins and instructors (the API scopes rows).
export const metadata = { title: r.metaTitle(r.scoreTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const user = await requireStaff('/admin-dashboard/report/examination-score');
    return <AttemptsReport user={user} name="examination-score" initial={parseReportQuery((await searchParams) || {})} />;
}

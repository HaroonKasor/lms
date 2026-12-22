import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import { AiFeedback } from '@/components/admin/reports/AiReports';
import { parseFeedbackQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 C1 ฟีดแบ็ก AI (Figma 333:24375). Admin only.
export const metadata = { title: r.metaTitle(r.feedbackTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/ai-feedback');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <AiFeedback user={user} initial={parseFeedbackQuery((await searchParams) || {})} />;
}

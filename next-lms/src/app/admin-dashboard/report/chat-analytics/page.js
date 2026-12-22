import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import { ChatAnalytics } from '@/components/admin/reports/AiReports';
import { r } from '@/components/admin/reports/strings';

// Phase 5 A1 วิเคราะห์แชต (Figma 330:22256). Admin only.
export const metadata = { title: r.metaTitle(r.chatTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/chat-analytics');
    if (!allowed) return <ForbiddenPage user={user} />;
    const weeks = Number((await searchParams)?.weeks);
    return <ChatAnalytics user={user} initialWeeks={[4, 8, 12].includes(weeks) ? weeks : 8} />;
}

import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import ConsentLog from '@/components/admin/reports/ConsentLog';
import { parseConsentQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';

// Phase 5 F1 การยินยอมคุกกี้ (Figma 334:26893). Admin only.
export const metadata = { title: r.metaTitle(r.consentTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/cookie-consent');
    if (!allowed) return <ForbiddenPage user={user} />;
    return <ConsentLog user={user} initial={parseConsentQuery((await searchParams) || {})} />;
}
